// Deterministic grader for graph-exec plan decisions. Pure: no I/O, no model calls.
//
// grade(expected, outputText) -> { checks: [{ name, pass, reason }], pass }
//
// outputText is the agent's final message. The LAST JSON object in it is graded
// (a fenced ```json block or a bare object). Unparseable output fails every check.
//
// expected.json fields:
//   decision        "direct" | "graph"                       (always checked)
//   required_files  [path]   every file must be owned by some node        (graph)
//   high_risk_files [path]   some node owning each must have risk "high"  (optional)
//   before          [[a, b]] the first node owning a must sit in an earlier wave than
//                            the last node owning b (shared interface first; a
//                            scaffold node may stub b early, the real work comes later) (optional)

const RISKS = new Set(["low", "high"]);

export function checkNames(expected) {
  if (expected.decision === "direct") return ["decision", "nodes_empty", "reason_given"];
  const names = ["decision", "nodes_complete", "owned_files_disjoint", "depends_on_earlier_wave", "required_files_owned"];
  if (expected.high_risk_files?.length) names.push("high_risk_where_expected");
  if (expected.before?.length) names.push("interface_before_consumers");
  return names;
}

// Every top-level balanced {...} in text, string-aware. Returns the parsed
// objects in order of appearance; spans that do not parse are skipped.
function jsonObjects(text) {
  const found = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "{") continue;
    let depth = 0;
    let inStr = false;
    let esc = false;
    let end = -1;
    for (let j = i; j < text.length; j++) {
      const c = text[j];
      if (inStr) {
        if (esc) esc = false;
        else if (c === "\\") esc = true;
        else if (c === '"') inStr = false;
        continue;
      }
      if (c === '"') inStr = true;
      else if (c === "{") depth++;
      else if (c === "}" && --depth === 0) {
        end = j;
        break;
      }
    }
    if (end < 0) continue;
    try {
      const v = JSON.parse(text.slice(i, end + 1));
      if (v && typeof v === "object" && !Array.isArray(v)) {
        found.push(v);
        i = end;
      }
    } catch {
      // not JSON; keep scanning inside this span
    }
  }
  return found;
}

export function extractLastJson(text) {
  const all = jsonObjects(typeof text === "string" ? text : "");
  return all.length ? all[all.length - 1] : null;
}

const norm = (p) => String(p).trim().replace(/\\/g, "/").replace(/^\.\//, "");
const overlaps = (a, b) => a === b || (a.endsWith("/") && b.startsWith(a)) || (b.endsWith("/") && a.startsWith(b));
const owns = (node, file) => node.owned_files.some((o) => overlaps(norm(o), norm(file)));
const isStrArray = (v) => Array.isArray(v) && v.every((s) => typeof s === "string");

function wellFormed(n) {
  if (!n || typeof n !== "object") return "node is not an object";
  const id = n.id;
  if (typeof id !== "string" || !/^[a-z0-9_-]+$/.test(id)) return `bad id ${JSON.stringify(id)}`;
  if (!Number.isInteger(n.wave) || n.wave < 1) return `${id}: wave must be an integer >= 1`;
  if (!isStrArray(n.depends_on)) return `${id}: depends_on must be an array of ids`;
  if (!isStrArray(n.owned_files) || n.owned_files.length === 0) return `${id}: owned_files must be a non-empty array`;
  if (n.owned_files.some((f) => /[*?]/.test(f))) return `${id}: owned_files must be exact paths, not globs`;
  if (typeof n.verify_cmd !== "string" || n.verify_cmd.trim() === "") return `${id}: verify_cmd is empty`;
  if (!RISKS.has(n.risk)) return `${id}: risk must be "low" or "high"`;
  return null;
}

export function grade(expected, outputText) {
  const names = checkNames(expected);
  const failAll = (reason) => finish(names.map((name) => ({ name, pass: false, reason })));
  const out = extractLastJson(outputText);
  if (!out) return failAll("no parseable JSON object in output");
  if (typeof out.decision !== "string") return failAll("output JSON has no string `decision`");

  const results = [];
  const add = (name, pass, reason) => results.push({ name, pass, reason: pass ? "ok" : reason });
  const decisionOk = out.decision === expected.decision;
  const decisionReason = `decision is ${JSON.stringify(out.decision)}, expected ${JSON.stringify(expected.decision)}`;
  const nodes = Array.isArray(out.nodes) ? out.nodes : null;

  if (expected.decision === "direct") {
    add("decision", decisionOk, decisionReason);
    add("nodes_empty", nodes !== null && nodes.length === 0, `nodes must be [] for direct, got ${nodes === null ? "non-array" : nodes.length + " node(s)"}`);
    add("reason_given", typeof out.reason === "string" && out.reason.trim() !== "", "reason is empty");
    return finish(results);
  }

  add("decision", decisionOk, decisionReason);
  const bad = nodes === null ? "nodes is not an array" : nodes.length === 0 ? "no nodes in a graph plan" : null;
  if (bad) {
    for (const name of names.slice(1)) add(name, false, bad);
    return finish(results);
  }

  const malformed = nodes.map(wellFormed).find(Boolean);
  const ids = nodes.map((n) => n?.id);
  const dupe = ids.find((id, i) => ids.indexOf(id) !== i);
  // Structural problems make the relational checks meaningless; report once, fail them.
  const structural = malformed ?? (dupe !== undefined ? `duplicate node id ${dupe}` : null);
  add("nodes_complete", structural === null, structural);
  if (structural !== null) {
    for (const name of names.slice(1)) if (name !== "nodes_complete") add(name, false, `skipped: ${structural}`);
    results.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
    return finish(results);
  }

  const byId = new Map(nodes.map((n) => [n.id, n]));

  const clashes = [];
  for (const [i, a] of nodes.entries()) {
    for (const b of nodes.slice(i + 1)) {
      if (a.wave !== b.wave) continue;
      const hit = a.owned_files.find((f) => b.owned_files.some((g) => overlaps(norm(f), norm(g))));
      if (hit) clashes.push(`${a.id} and ${b.id} both own ${norm(hit)} in wave ${a.wave}`);
    }
  }
  add("owned_files_disjoint", clashes.length === 0, clashes.join("; "));

  const badDeps = [];
  for (const n of nodes) {
    for (const d of n.depends_on) {
      const up = byId.get(d);
      if (!up) badDeps.push(`${n.id} depends on unknown node ${d}`);
      else if (up.wave >= n.wave) badDeps.push(`${n.id} (wave ${n.wave}) depends on ${d} (wave ${up.wave}), not an earlier wave`);
    }
  }
  add("depends_on_earlier_wave", badDeps.length === 0, badDeps.join("; "));

  const missing = (expected.required_files ?? []).filter((f) => !nodes.some((n) => owns(n, f)));
  add("required_files_owned", missing.length === 0, `no node owns: ${missing.join(", ")}`);

  if (expected.high_risk_files?.length) {
    const low = expected.high_risk_files.filter((f) => {
      const owners = nodes.filter((n) => owns(n, f));
      return !owners.some((n) => n.risk === "high");
    });
    add("high_risk_where_expected", low.length === 0, `not owned by a risk:high node: ${low.join(", ")}`);
  }

  if (expected.before?.length) {
    const wrong = [];
    for (const [first, then] of expected.before) {
      const a = nodes.filter((n) => owns(n, first));
      const b = nodes.filter((n) => owns(n, then));
      if (!a.length || !b.length) wrong.push(`${first} or ${then} is not owned`);
      else if (!(Math.min(...a.map((n) => n.wave)) < Math.max(...b.map((n) => n.wave)))) wrong.push(`${first} is not in an earlier wave than the last node that owns ${then}`);
    }
    add("interface_before_consumers", wrong.length === 0, wrong.join("; "));
  }

  return finish(results);
}

function finish(checks) {
  return { checks, pass: checks.length > 0 && checks.every((c) => c.pass) };
}
