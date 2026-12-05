#!/usr/bin/env node
// Runs the graph-exec plan-decision evals against a real model (costs tokens).
// Usage: node evals/run.mjs [--set cases|holdout] [--case <id>]... [--runs N]
//          [--model M] [--concurrency N] [--max-cost USD] [--out file] [--relock]
// Exit codes: 0 ok, 2 bad usage or missing case, 3 cases.lock mismatch.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { grade } from "./grader.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SKILL_MD = resolve(HERE, "..", "skills", "graph-exec", "SKILL.md");
const TIMEOUT_MS = 300_000;
const SCHEMA =
  '{"decision":"direct"|"graph","reason":string,"nodes":[{"id":string,"wave":number,"depends_on":[string],"owned_files":[string],"verify_cmd":string,"risk":"low"|"high"}]} ' +
  "(nodes is [] when decision is direct; wave is 1-based)";

const sha256 = (data) => createHash("sha256").update(data).digest("hex");
const lf = (buf) => Buffer.from(buf.toString("utf8").replace(/\r\n/g, "\n"));

function listFiles(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listFiles(join(dir, e.name)) : [join(dir, e.name)]));
}

// sha256 over the sorted files of cases/, holdout/, grader.mjs, run.mjs (line endings normalised).
export function computeLock(root = HERE) {
  const files = [...listFiles(join(root, "cases")), ...listFiles(join(root, "holdout")), join(root, "grader.mjs"), join(root, "run.mjs")]
    .map((f) => relative(root, f).split(sep).join("/"))
    .sort();
  const h = createHash("sha256");
  for (const rel of files) h.update(`${rel}\n${sha256(lf(readFileSync(join(root, rel))))}\n`);
  return h.digest("hex");
}

// Answer text, cost and stop error from `omp --mode json` stdout (JSONL). The text joins every
// assistant message, because a model may give the JSON answer and then end on a prose follow-up turn;
// the grader takes the last JSON object in it.
export function parseAgentEnd(stdout) {
  let end = null;
  for (const line of stdout.split(/\r?\n/)) {
    if (!line.startsWith("{")) continue;
    try {
      const ev = JSON.parse(line);
      if (ev.type === "agent_end") end = ev;
    } catch {
      // partial or non-JSON line
    }
  }
  if (!end) return { found: false, text: "", cost: 0, error: "no agent_end event in omp output" };
  const assistants = (end.messages ?? []).filter((m) => m.role === "assistant");
  const last = assistants[assistants.length - 1];
  const text = assistants.map((m) => (m.content ?? []).filter((p) => p.type === "text").map((p) => p.text).join("")).join("\n\n");
  const cost = assistants.reduce((s, m) => s + (m.usage?.cost?.total ?? 0), 0);
  const error = last?.stopReason === "error" || last?.stopReason === "aborted" ? String(last.errorMessage ?? last.stopReason) : null;
  return { found: true, text, cost, error };
}

export function buildPrompt(input) {
  return `Read ${SKILL_MD} (and any files it links) and follow it for the task below. Do NOT execute the task: only produce the decision the skill asks for, as ONE JSON object in a \`\`\`json block matching this schema: ${SCHEMA}. Task:\n${input}`;
}

function parseArgs(argv) {
  const o = { set: "cases", cases: [], runs: 3, model: process.env.MODEL || "anthropic/claude-haiku-5-5", concurrency: 4, maxCost: 0.5, out: null, relock: false };
  const need = (i, flag) => {
    if (i + 1 >= argv.length) usage(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--set") o.set = need(i++, a);
    else if (a === "--case") o.cases.push(need(i++, a));
    else if (a === "--runs") o.runs = Number(need(i++, a));
    else if (a === "--model") o.model = need(i++, a);
    else if (a === "--concurrency") o.concurrency = Number(need(i++, a));
    else if (a === "--max-cost") o.maxCost = Number(need(i++, a));
    else if (a === "--out") o.out = need(i++, a);
    else if (a === "--relock") o.relock = true;
    else usage(`unknown argument ${a}`);
  }
  if (!["cases", "holdout"].includes(o.set)) usage("--set must be cases or holdout");
  for (const [k, v] of [["--runs", o.runs], ["--concurrency", o.concurrency]]) if (!Number.isInteger(v) || v < 1) usage(`${k} must be a positive integer`);
  if (!(o.maxCost > 0)) usage("--max-cost must be a positive number");
  return o;
}

function usage(msg) {
  console.error(`run.mjs: ${msg}\nusage: node evals/run.mjs [--set cases|holdout] [--case <id>]... [--runs N] [--model M] [--concurrency N] [--max-cost USD] [--out file] [--relock]`);
  process.exit(2);
}

function runOmp(prompt, o) {
  return new Promise((done) => {
    const cwd = mkdtempSync(join(tmpdir(), "graph-exec-eval-"));
    const args = ["-p", "--mode", "json", "--no-session", "--model", o.model, "--max-cost", String(o.maxCost), "--tools", "read,grep,glob", prompt];
    const t0 = Date.now();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;
    const finish = (extra) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        rmSync(cwd, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      } catch {
        // best-effort: a temp dir that cannot be removed (Windows file locks) must not fail the run
      }
      done({ stdout, stderr, secs: (Date.now() - t0) / 1000, timedOut, ...extra });
    };
    const child = spawn("omp", args, { cwd, shell: false, windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill();
    }, TIMEOUT_MS);
    child.stdout.on("data", (d) => (stdout += d));
    child.stderr.on("data", (d) => (stderr += d));
    child.on("error", (e) => finish({ spawnError: e.message }));
    child.on("close", (code) => finish({ code }));
  });
}

function loadCases(dir, only) {
  const ids = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];
  const unknown = only.filter((c) => !ids.includes(c));
  if (unknown.length) usage(`unknown case(s) in this set: ${unknown.join(", ")}`);
  return (only.length ? ids.filter((id) => only.includes(id)) : ids).map((id) => ({
    id,
    input: readFileSync(join(dir, id, "input.md"), "utf8"),
    expected: JSON.parse(readFileSync(join(dir, id, "expected.json"), "utf8")),
  }));
}

async function pool(jobs, limit) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, jobs.length) }, async () => {
      while (next < jobs.length) await jobs[next++]();
    }),
  );
}

const pct = (n, d) => (d === 0 ? 0 : Math.round((1000 * n) / d) / 10);
const usd = (n) => `$${n.toFixed(4)}`;

function report({ o, date, results, totalCost, skillSha, rawDir }) {
  const rows = results.map((r) => {
    const checksTotal = r.runs.reduce((s, x) => s + x.grade.checks.length, 0);
    const checksPassed = r.runs.reduce((s, x) => s + x.grade.checks.filter((c) => c.pass).length, 0);
    const runsPassed = r.runs.filter((x) => x.grade.pass).length;
    return {
      id: r.id,
      runsPassed,
      runs: r.runs.length,
      checksTotal,
      checksPassed,
      checkPct: pct(checksPassed, checksTotal),
      flaky: runsPassed > 0 && runsPassed < r.runs.length,
      cost: r.runs.reduce((s, x) => s + x.cost, 0) / r.runs.length,
      secs: r.runs.reduce((s, x) => s + x.secs, 0) / r.runs.length,
      errors: r.runs.filter((x) => x.error).length,
      failing: r.runs.flatMap((x) => x.grade.checks.filter((c) => !c.pass).map((c) => `${c.name}: ${c.reason}`)),
    };
  });
  const checksTotal = rows.reduce((s, r) => s + r.checksTotal, 0);
  const checksPassed = rows.reduce((s, r) => s + r.checksPassed, 0);
  const passRate = pct(checksPassed, checksTotal);
  const lines = [
    `# graph-exec eval report: ${o.set}, ${date}`,
    "",
    `- Model: \`${o.model}\`, ${o.runs} run(s) per case, max cost per run $${o.maxCost}`,
    `- SKILL.md sha256: \`${skillSha}\``,
    `- **Overall pass rate: ${passRate}%** (${checksPassed}/${checksTotal} checks across all runs)`,
    `- Cases with all runs passing: ${rows.filter((r) => r.runsPassed === r.runs).length}/${rows.length}; flaky: ${rows.filter((r) => r.flaky).length}`,
    `- Total cost: ${usd(totalCost)}`,
    `- Raw model outputs: \`${rawDir}\``,
    "",
    "| Case | Runs passed | Check pass % | Flaky | Avg cost | Avg secs | Run errors |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((r) => `| ${r.id} | ${r.runsPassed}/${r.runs} | ${r.checkPct}% | ${r.flaky ? "yes" : "no"} | ${usd(r.cost)} | ${r.secs.toFixed(1)} | ${r.errors} |`),
    "",
    "## Worst cases",
    "",
  ];
  const worst = [...rows].sort((a, b) => a.checkPct - b.checkPct || a.runsPassed - b.runsPassed).filter((r) => r.failing.length).slice(0, 3);
  if (!worst.length) lines.push("None: every check passed in every run.");
  for (const r of worst) {
    const counts = new Map();
    for (const f of r.failing) counts.set(f, (counts.get(f) ?? 0) + 1);
    lines.push(`### ${r.id} (${r.runsPassed}/${r.runs} runs passed, ${r.checkPct}% of checks)`, "");
    for (const [f, n] of counts) lines.push(`- ${n}x ${f}`);
    lines.push("");
  }
  return { text: lines.join("\n") + "\n", passRate, rows };
}

async function main() {
  const o = parseArgs(process.argv.slice(2));
  const lockFile = join(HERE, "cases.lock");
  const actual = computeLock();
  if (o.relock) {
    writeFileSync(lockFile, actual + "\n");
    console.error(`cases.lock rewritten: ${actual}`);
  } else {
    const locked = existsSync(lockFile) ? readFileSync(lockFile, "utf8").trim() : "(missing)";
    if (locked !== actual) {
      console.error(`run.mjs: cases.lock mismatch.\n  locked: ${locked}\n  actual: ${actual}\nThe cases, holdout, grader.mjs or run.mjs changed since the lock was written. Review the change; if it is intended, rerun with --relock.`);
      process.exit(3);
    }
  }

  const cases = loadCases(join(HERE, o.set === "cases" ? "cases" : "holdout"), o.cases);
  if (!cases.length) usage(`no cases found in ${o.set}/`);
  const date = new Date().toISOString().slice(0, 10);
  const out = resolve(o.out ?? join(HERE, "results", `${date}-${o.set}.md`));
  const rawDir = mkdtempSync(join(tmpdir(), "graph-exec-eval-out-"));
  const results = cases.map((c) => ({ id: c.id, runs: [] }));
  const prompts = cases.map((c) => buildPrompt(c.input));
  const jobs = [];
  for (let n = 1; n <= o.runs; n++) {
    cases.forEach((c, i) => {
      jobs.push(async () => {
        const r = await runOmp(prompts[i], o);
        const parsed = parseAgentEnd(r.stdout);
        const error = r.spawnError ?? (r.timedOut ? `timed out after ${TIMEOUT_MS / 1000}s` : parsed.error ?? (parsed.found ? null : `exit ${r.code}: ${r.stderr.trim().slice(0, 200) || parsed.error}`));
        const g = grade(c.expected, parsed.text);
        if (error) for (const ch of g.checks) if (!ch.pass) ch.reason = `${ch.reason} [run error: ${error}]`;
        writeFileSync(join(rawDir, `${c.id}.run${n}.txt`), parsed.text || r.stdout.slice(0, 4000));
        results[i].runs.push({ grade: g, cost: parsed.cost, secs: r.secs, error });
        console.error(`${g.pass ? "PASS" : "FAIL"} ${c.id} run ${n} (${r.secs.toFixed(1)}s, ${usd(parsed.cost)})${error ? ` [${error}]` : ""}`);
      });
    });
  }
  await pool(jobs, o.concurrency);

  const totalCost = results.reduce((s, r) => s + r.runs.reduce((a, x) => a + x.cost, 0), 0);
  const skillSha = sha256(readFileSync(SKILL_MD));
  const { text, passRate } = report({ o, date, results, totalCost, skillSha, rawDir });
  mkdirSync(dirname(out), { recursive: true });
  mkdirSync(join(HERE, "results"), { recursive: true });
  writeFileSync(out, text);
  const errored = results.reduce((s, r) => s + r.runs.filter((x) => x.error).length, 0);
  console.error(`report: ${out}\npass rate: ${passRate}%  cost: ${usd(totalCost)}`);
  if (errored) {
    // Rate limits, timeouts and crashes say nothing about SKILL.md; a score built on them must not be compared.
    console.error(`INVALID: ${errored} run(s) hit harness errors (rate limit, timeout, crash). Not added to history.jsonl; rerun later.`);
    process.exit(4);
  }
  appendFileSync(join(HERE, "results", "history.jsonl"), JSON.stringify({ date, set: o.set, model: o.model, runs: o.runs, passRate, cost: Number(totalCost.toFixed(4)), skillSha256: skillSha }) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await main();
