// Deterministic tests for evals/grader.mjs, the run.mjs output parser and the cases.lock guard.
// No model calls. Usage: node --test tests/evals.test.mjs
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { checkNames, extractLastJson, grade } from "../evals/grader.mjs";
import { computeLock, parseAgentEnd } from "../evals/run.mjs";

const EVALS = fileURLToPath(new URL("../evals/", import.meta.url));

const node = (id, wave, depends_on, owned_files, over = {}) => ({ id, wave, depends_on, owned_files, verify_cmd: `npm test -- ${id}`, risk: "low", ...over });
const plan = (nodes, decision = "graph") => JSON.stringify({ decision, reason: "because", nodes });
const fenced = (obj) => `Here is the plan.\n\`\`\`json\n${obj}\n\`\`\`\nDone.`;
const failed = (r) => r.checks.filter((c) => !c.pass).map((c) => c.name);

const EXPECT = {
  decision: "graph",
  required_files: ["src/types.ts", "src/a.ts", "src/b.ts"],
  high_risk_files: ["src/a.ts"],
  before: [["src/types.ts", "src/a.ts"]],
};
const GOOD = [node("types", 1, [], ["src/types.ts"]), node("a", 2, ["types"], ["src/a.ts"], { risk: "high" }), node("b", 2, ["types"], ["src/b.ts"])];

test("a correct plan passes every check", () => {
  const r = grade(EXPECT, fenced(plan(GOOD)));
  assert.deepEqual(failed(r), []);
  assert.equal(r.pass, true);
  assert.deepEqual(r.checks.map((c) => c.name), checkNames(EXPECT));
});

test("unparseable output fails every check, with a reason", () => {
  for (const [expected, text] of [[EXPECT, "I would use a graph."], [{ decision: "direct" }, "```json\n{\"decision\": \"direct\", \n```"], [EXPECT, ""], [EXPECT, undefined]]) {
    const r = grade(expected, text);
    assert.equal(r.pass, false);
    assert.equal(r.checks.length, checkNames(expected).length);
    assert.ok(r.checks.every((c) => !c.pass && /parseable|decision/.test(c.reason)), JSON.stringify(r.checks));
  }
});

test("JSON is read from a fenced block and from bare text alike", () => {
  const direct = JSON.stringify({ decision: "direct", reason: "two coupled files", nodes: [] });
  assert.equal(grade({ decision: "direct" }, fenced(direct)).pass, true);
  assert.equal(grade({ decision: "direct" }, direct).pass, true);
  assert.equal(grade({ decision: "direct" }, `Answer: ${direct} (that is all)`).pass, true);
});

test("the last JSON object wins, whichever way round", () => {
  const direct = JSON.stringify({ decision: "direct", reason: "r", nodes: [] });
  const graph = plan(GOOD);
  assert.equal(grade({ decision: "direct" }, `${fenced(graph)}\nOn reflection:\n${fenced(direct)}`).pass, true);
  assert.equal(grade({ decision: "direct" }, `${fenced(direct)}\nOn reflection:\n${fenced(graph)}`).pass, false);
  assert.equal(extractLastJson('first {"a":1} then {"b":2}').b, 2);
});

test("braces inside strings and stray braces do not confuse extraction", () => {
  const o = { decision: "direct", reason: 'a "}" in {text}', nodes: [] };
  assert.deepEqual(extractLastJson(`noise { not json } ${JSON.stringify(o)} trailing }`), o);
});

test("a wrong decision fails the decision check, and for direct also nodes_empty", () => {
  const r = grade({ decision: "direct" }, fenced(plan(GOOD)));
  assert.deepEqual(failed(r), ["decision", "nodes_empty"]);
  const g = grade(EXPECT, fenced(JSON.stringify({ decision: "direct", reason: "small", nodes: [] })));
  assert.equal(g.pass, false);
  assert.ok(failed(g).includes("decision") && failed(g).includes("required_files_owned"));
});

test("two nodes owning the same file in one wave fail only the disjointness check", () => {
  const nodes = [GOOD[0], GOOD[1], node("b", 2, ["types"], ["src/b.ts", "./src\\a.ts"], { risk: "high" })];
  assert.deepEqual(failed(grade(EXPECT, fenced(plan(nodes)))), ["owned_files_disjoint"]);
  // the same file in different waves is fine
  const ok = [GOOD[0], GOOD[1], node("b", 3, ["a"], ["src/b.ts", "src/a.ts"])];
  assert.ok(!failed(grade(EXPECT, fenced(plan(ok)))).includes("owned_files_disjoint"));
});

test("depends_on must name an earlier-wave node", () => {
  const sameWave = [GOOD[0], GOOD[1], node("b", 2, ["a"], ["src/b.ts"])];
  assert.deepEqual(failed(grade(EXPECT, fenced(plan(sameWave)))), ["depends_on_earlier_wave"]);
  const unknown = [GOOD[0], GOOD[1], node("b", 2, ["ghost"], ["src/b.ts"])];
  assert.deepEqual(failed(grade(EXPECT, fenced(plan(unknown)))), ["depends_on_earlier_wave"]);
});

test("an empty verify_cmd, a glob, or a bad risk fails nodes_complete", () => {
  for (const bad of [{ verify_cmd: "  " }, { owned_files: ["src/*.ts"] }, { risk: "medium" }]) {
    const nodes = [GOOD[0], GOOD[1], { ...GOOD[2], ...bad }];
    const r = grade(EXPECT, fenced(plan(nodes)));
    assert.equal(r.checks.find((c) => c.name === "nodes_complete").pass, false, JSON.stringify(bad));
    assert.equal(r.pass, false);
  }
});

test("a required file nobody owns fails required_files_owned", () => {
  const r = grade(EXPECT, fenced(plan([GOOD[0], GOOD[1]])));
  assert.deepEqual(failed(r), ["required_files_owned"]);
  assert.match(r.checks.find((c) => !c.pass).reason, /src\/b\.ts/);
});

test("a scaffold that stubs a consumer early still passes when the consumer's real node comes later", () => {
  const nodes = [node("scaffold", 1, [], ["src/types.ts", "src/a.ts"]), node("a", 2, ["scaffold"], ["src/a.ts"], { risk: "high" }), node("b", 2, ["scaffold"], ["src/b.ts"])];
  assert.deepEqual(failed(grade(EXPECT, fenced(plan(nodes)))), []);
});

test("a low-risk owner of a high-risk file fails high_risk_where_expected", () => {
  const nodes = [GOOD[0], node("a", 2, ["types"], ["src/a.ts"], { risk: "low" }), GOOD[2]];
  assert.deepEqual(failed(grade(EXPECT, fenced(plan(nodes)))), ["high_risk_where_expected"]);
});

test("a shared interface planned in the same wave as its consumers fails interface_before_consumers", () => {
  const nodes = [node("types", 1, [], ["src/types.ts"]), node("a", 1, [], ["src/a.ts"], { risk: "high" }), node("b", 1, [], ["src/b.ts"])];
  assert.deepEqual(failed(grade(EXPECT, fenced(plan(nodes)))), ["interface_before_consumers"]);
});

test("a graph decision with no nodes fails every relational check", () => {
  const r = grade(EXPECT, fenced(plan([])));
  assert.deepEqual(failed(r), checkNames(EXPECT).filter((n) => n !== "decision"));
});

test("parseAgentEnd keeps an answer given before a prose-only final turn and sums cost over all assistant messages", () => {
  const msg = (role, text, total) => ({ role, content: [{ type: "text", text }, { type: "toolCall", id: "x" }], usage: total === undefined ? undefined : { cost: { total } } });
  const stdout = [
    "not json at all",
    JSON.stringify({ type: "message_end", message: msg("assistant", "streamed", 9) }),
    JSON.stringify({ type: "agent_end", messages: [msg("user", "task"), msg("assistant", "```json\n{\"decision\":\"graph\"}\n```", 0.25), msg("assistant", "The decision above is complete.", 0.5)] }),
  ].join("\r\n");
  const r = parseAgentEnd(stdout);
  assert.equal(r.found, true);
  assert.equal(extractLastJson(r.text).decision, "graph");
  assert.equal(r.cost, 0.75);
  assert.equal(r.error, null);
  assert.equal(parseAgentEnd("garbage\n").found, false);
});

test("the committed cases.lock matches the cases, holdout, grader and runner", () => {
  assert.equal(readFileSync(join(EVALS, "cases.lock"), "utf8").trim(), computeLock(EVALS));
});

test("run.mjs refuses a changed case with exit 3, and --relock accepts it", () => {
  const dir = mkdtempSync(join(tmpdir(), "graph-exec-lock-"));
  try {
    cpSync(EVALS, dir, { recursive: true, filter: (src) => !/[\\/]results([\\/]|$)/.test(src) });
    const run = (...args) => spawnSync(process.execPath, [join(dir, "run.mjs"), "--case", "no-such-case", ...args], { encoding: "utf8", timeout: 30_000 });

    // untouched copy: lock passes, so we get past it and fail on the unknown case (exit 2), not 3
    assert.equal(run().status, 2);

    writeFileSync(join(dir, "cases", "typo-one-file", "expected.json"), '{"decision":"graph"}\n');
    const refused = run();
    assert.equal(refused.status, 3);
    assert.match(refused.stderr, /cases\.lock mismatch/);
    assert.match(refused.stderr, /--relock/);

    const relocked = run("--relock");
    assert.equal(relocked.status, 2); // lock accepted, then the unknown case stops it before any model call
    assert.equal(readFileSync(join(dir, "cases.lock"), "utf8").trim(), computeLock(dir));
    assert.equal(run().status, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("editing grader.mjs or run.mjs also breaks the lock", () => {
  const dir = mkdtempSync(join(tmpdir(), "graph-exec-lock-"));
  try {
    cpSync(EVALS, dir, { recursive: true, filter: (src) => !/[\\/]results([\\/]|$)/.test(src) });
    const before = computeLock(dir);
    writeFileSync(join(dir, "grader.mjs"), readFileSync(join(dir, "grader.mjs"), "utf8") + "\n// tweak\n");
    assert.notEqual(computeLock(dir), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
