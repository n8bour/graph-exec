#!/usr/bin/env bash
# Exercises skills/graph-exec/scripts/{node,gate}.sh against a throwaway git repo.
# Usage: bash tests/test.sh   (exit 0 = all cases passed)
set -uo pipefail

SCRIPTS="$(cd "$(dirname "$0")/.." && pwd)/skills/graph-exec/scripts"
GATE="$SCRIPTS/gate.sh"
NODE="$SCRIPTS/node.sh"
T=$(mktemp -d)
export GRAPH_EXEC_WORKTREES="$T/worktrees"
REPO="$T/repo"
mkdir -p "$REPO"
cd "$REPO"

git init -q
git config user.email test@example.com
git config user.name test
git config core.autocrlf false
mkdir -p src
echo a > src/a.txt
echo b > src/b.txt
git add . && git commit -qm base
BASE=$(git rev-parse HEAD)

git checkout -qb ok && echo a2 > src/a.txt && git commit -qam ok
git checkout -q "$BASE" && git checkout -qb oos && echo a3 > src/a.txt && echo b3 > src/b.txt && git commit -qam oos
git checkout -q "$BASE" && git checkout -qb ren && git mv src/a.txt src/c.txt && git commit -qm ren
git checkout -q "$BASE" && git checkout -qb main

FAILED=0
ok()   { echo "ok   $1"; }
fail() { echo "FAIL $1"; FAILED=$((FAILED + 1)); }

# expect <name> <exit> <text> <command...>
expect() {
  local name="$1" want_rc="$2" want_text="$3"
  shift 3
  local out rc
  out=$("$@" 2>&1)
  rc=$?
  if [[ "$rc" == "$want_rc" && "$out" == *"$want_text"* ]]; then
    ok "$name"
  else
    fail "$name: exit $rc (want $want_rc), output:"
    printf '%s\n' "$out" | sed 's/^/     /'
  fi
}

echo "# gate.sh"
expect "pass"                  0 "GATE PASS"    bash "$GATE" --branch ok --owned 'src\a.txt' --verify 'grep -q a2 src/a.txt'
expect "setup failure"         1 "Setup failed" bash "$GATE" --branch ok --owned src/a.txt --setup false --verify true
expect "verify failure + tail" 1 "noisy"        bash "$GATE" --branch ok --owned src/a.txt --static true --verify 'echo noisy; false'
expect "out-of-scope edit"     1 "src/b.txt"    bash "$GATE" --branch oos --owned src/a.txt --verify true
expect "rename, one path"      1 "Out-of-scope" bash "$GATE" --branch ren --owned src/c.txt --verify true
expect "rename, both paths"    0 "GATE PASS"    bash "$GATE" --branch ren --owned 'src/a.txt, src/c.txt' --verify 'test -f src/c.txt'
expect "no changes"            1 "No changes"   bash "$GATE" --base "$BASE" --branch "$BASE" --owned src/a.txt --verify true
expect "unknown ref"           2 "Unknown ref"  bash "$GATE" --branch nope --owned src/a.txt --verify true
expect "missing args"          2 "Usage"        bash "$GATE" --branch ok

echo "# node.sh + gate.sh flow"
expect "invalid id"            2 "Invalid id"   bash "$NODE" start Bad/Id
WA=$(bash "$NODE" start node-a) && ok "start node-a" || fail "start node-a"
WB=$(bash "$NODE" start node-b) && ok "start node-b" || fail "start node-b"
expect "start twice"           2 "already exists" bash "$NODE" start node-a
[[ "$(bash "$NODE" path node-a)" == "$WA" ]] && ok "path matches start" || fail "path matches start"

echo a-done > "$WA/src/a.txt"
echo b-done > "$WB/src/b.txt"
echo stray > "$WB/src/a.txt"
expect "commit node-a"         0 "graph/node-a" bash "$NODE" commit node-a
expect "commit node-b"         0 "graph/node-b" bash "$NODE" commit node-b
expect "commit, nothing new"   0 "Nothing new"  bash "$NODE" commit node-a
expect "gate node-a"           0 "GATE PASS"    bash "$GATE" --branch graph/node-a --owned src/a.txt --verify 'grep -q a-done src/a.txt'
expect "gate node-b, stray"    1 "src/a.txt"    bash "$GATE" --branch graph/node-b --owned src/b.txt --verify true

git -C "$WB" checkout -q "$BASE" -- src/a.txt
expect "retry commit node-b"   0 "graph/node-b" bash "$NODE" commit node-b
expect "gate node-b, retried"  0 "GATE PASS"    bash "$GATE" --branch graph/node-b --owned src/b.txt --verify 'grep -q b-done src/b.txt'

git merge -q --no-ff --no-edit graph/node-a && git merge -q --no-ff --no-edit graph/node-b && ok "merge both" || fail "merge both"
expect "drop node-a"           0 "Dropped"      bash "$NODE" drop node-a
expect "drop node-b"           0 "Dropped"      bash "$NODE" drop node-b
[[ "$(cat src/a.txt)" == a-done && "$(cat src/b.txt)" == b-done ]] && ok "main has both results" || fail "main has both results"

echo "# cleanup"
[[ $(git worktree list --porcelain | grep -c '^worktree ') -eq 1 ]] && ok "no leftover worktrees" || { fail "leftover worktrees"; git worktree list; }
[[ -z "$(git branch --list 'graph/*')" ]] && ok "no leftover graph branches" || fail "leftover graph branches"
[[ ! -e "$GRAPH_EXEC_WORKTREES" ]] && ok "worktree dir removed" || fail "worktree dir removed"
[[ -z "$(git status --porcelain)" && "$(git branch --show-current)" == main ]] && ok "main checkout clean" || fail "main checkout clean"

cd /
rm -rf "$T"
echo "$FAILED failure(s)"
[[ $FAILED -eq 0 ]]
