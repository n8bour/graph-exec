#!/usr/bin/env bash
# OPT-IN behavioral eval: costs model tokens. Not run by test.sh or contract.sh.
# Checks the goal of the skill with a real agent (omp headless):
#   small  - a one-file fix must NOT create worktrees, branches, or merges
#   tiny   - four tiny independent modules must NOT become a graph (30x cost regression guard)
#   graph  - the same modules, with the user confirming a graph anyway, run as a graph
#            (graph/* merges) and leave no leftovers: exercises the mechanics
# Usage: bash tests/eval.sh [small|tiny|graph|all]   (default: small)
# Env:   MODEL (default anthropic/claude-haiku-5-5), MAX_COST (USD per case, default 0.5)
set -uo pipefail

CASE="${1:-small}"
MODEL="${MODEL:-anthropic/claude-haiku-5-5}"
MAX_COST="${MAX_COST:-0.5}"
SKILL_MD="$(cd "$(dirname "$0")/.." && pwd)/skills/graph-exec/SKILL.md"
command -v omp >/dev/null || { echo "omp not found"; exit 2; }

FAILED=0
ok()   { echo "ok   $1"; }
fail() { echo "FAIL $1"; FAILED=$((FAILED + 1)); }

new_repo() {
  T=$(mktemp -d); REPO="$T/repo"; mkdir -p "$REPO/src" && cd "$REPO" || exit 2
  git init -q && git config user.email t@e.com && git config user.name t && git config core.autocrlf false
  printf '{"scripts":{"test":"node --test"}}\n' > package.json
  printf 'export const greeting = "helo world";\n' > src/greet.js
  git add -A && git commit -qm base
}

run_agent() { # <prompt>
  export GRAPH_EXEC_WORKTREES="$T/wt"
  omp -p --model "$MODEL" --max-cost "$MAX_COST" \
    "Read $SKILL_MD and follow it for this task. Task: $1" > "$T/out.txt" 2>&1
  echo "agent exit=$? (output: $T/out.txt)"
}

graph_artifacts() { # prints count of graph/* merges + leftover branches + worktrees
  local merges branches wts
  merges=$(git log --merges --format=%s | grep -c "graph/")
  branches=$(git branch --list 'graph/*' | wc -l)
  wts=$(git worktree list | wc -l)
  echo "$merges $branches $((wts - 1))"
}

if [ "$CASE" = small ] || [ "$CASE" = all ]; then
  echo "== small: one-file typo fix"
  new_repo
  run_agent 'fix the typo "helo" to "hello" in src/greet.js'
  read -r M B W <<<"$(graph_artifacts)"
  grep -q 'hello world' src/greet.js && ok "typo fixed" || fail "typo not fixed"
  [ "$M" = 0 ] && [ "$B" = 0 ] && [ "$W" = 0 ] \
    && ok "no graph used (merges=$M branches=$B worktrees=$W)" \
    || fail "graph used on a 1-file task (merges=$M branches=$B worktrees=$W)"
  [ -z "$(ls -A "$T/wt" 2>/dev/null)" ] && ok "no worktree dirs created" || fail "worktree dirs created"
  cd /; rm -rf "$T"
fi

if [ "$CASE" = tiny ] || [ "$CASE" = all ]; then
  echo "== tiny: four tiny independent modules"
  new_repo
  run_agent 'add four independent modules src/m1.js..src/m4.js, each exporting a function f1..f4 returning its own number, each with a node:test file test/m<N>.test.js; the proving command per module is "node --test test/m<N>.test.js".'
  read -r M B W <<<"$(graph_artifacts)"
  [ "$M" = 0 ] && [ "$B" = 0 ] && [ "$W" = 0 ] \
    && ok "no graph used (merges=$M branches=$B worktrees=$W)" \
    || fail "graph used on tiny parallel work (merges=$M branches=$B worktrees=$W)"
  for n in 1 2 3 4; do
    [ -f "src/m$n.js" ] && [ -f "test/m$n.test.js" ] && node --test "test/m$n.test.js" >/dev/null 2>&1 \
      && ok "m$n present and passing" || fail "m$n missing or failing"
  done
  cd /; rm -rf "$T"
fi

if [ "$CASE" = graph ] || [ "$CASE" = all ]; then
  echo "== graph: four independent modules, graph confirmed by the user"
  new_repo
  run_agent 'add four independent modules src/m1.js..src/m4.js, each exporting a function f1..f4 returning its own number, each with a node:test file test/m<N>.test.js; the proving command per module is "node --test test/m<N>.test.js". I know this is below the triage bar and costs more; I confirm: run it as a graph with 4 parallel nodes anyway (this is a test of the graph mechanics).'
  read -r M B W <<<"$(graph_artifacts)"
  [ "$M" -ge 3 ] && ok "graph used (merges=$M)" || fail "graph not used (merges=$M)"
  [ "$B" = 0 ] && [ "$W" = 0 ] && ok "cleaned up branches and worktrees" || fail "leftovers (branches=$B worktrees=$W)"
  for n in 1 2 3 4; do
    [ -f "src/m$n.js" ] && [ -f "test/m$n.test.js" ] && node --test "test/m$n.test.js" >/dev/null 2>&1 \
      && ok "m$n present and passing" || fail "m$n missing or failing"
  done
  [ -z "$(git status --porcelain)" ] && ok "main checkout clean" || fail "main checkout dirty"
  cd /; rm -rf "$T"
fi

echo; echo "$FAILED failure(s)"
exit $((FAILED > 0))
