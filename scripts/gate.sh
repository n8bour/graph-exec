#!/usr/bin/env bash
# Zero-token deterministic gate for graph-exec nodes.
# Checks out <branch> in a throwaway worktree, enforces file ownership on
# <base>...<branch> (changes since the fork point), then runs setup/static/verify
# there. --base defaults to HEAD. Exit 0 pass, 1 fail, 2 misuse.
set -euo pipefail

BASE="HEAD"
BRANCH=""
OWNED=""
SETUP_CMD=""
STATIC_CMD=""
VERIFY_CMD=""
TAIL_LINES=60

usage() {
  echo "Usage: gate.sh --branch <ref> --owned <f1,f2> --verify <cmd> [--base <ref>] [--setup <cmd>] [--static <cmd>]" >&2
  exit 2
}

while [[ $# -gt 0 ]]; do
  [[ $# -ge 2 ]] || usage
  case "$1" in
    --base)   BASE="$2" ;;
    --branch) BRANCH="$2" ;;
    --owned)  OWNED="$2" ;;
    --setup)  SETUP_CMD="$2" ;;
    --static) STATIC_CMD="$2" ;;
    --verify) VERIFY_CMD="$2" ;;
    *) echo "Unknown arg: $1" >&2; usage ;;
  esac
  shift 2
done

[[ -n "$BRANCH" && -n "$OWNED" && -n "$VERIFY_CMD" ]] || usage

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "[GATE ERROR] Not inside a git repository." >&2; exit 2; }
cd "$ROOT"
for ref in "$BASE" "$BRANCH"; do
  git rev-parse --verify --quiet "${ref}^{commit}" >/dev/null || { echo "[GATE ERROR] Unknown ref: $ref" >&2; exit 2; }
done

# 1. Scope lock (renames listed as delete + add, so both paths must be owned).
declare -A ALLOWED=()
IFS=',' read -r -a OWNED_LIST <<< "$OWNED"
for f in "${OWNED_LIST[@]}"; do
  f="${f//\\//}"
  f="${f#"${f%%[![:space:]]*}"}"
  f="${f%"${f##*[![:space:]]}"}"
  f="${f#./}"
  [[ -n "$f" ]] && ALLOWED["$f"]=1
done

CHANGED=$(git -c core.quotePath=false diff --no-renames --name-only "${BASE}...${BRANCH}")
if [[ -z "$CHANGED" ]]; then
  echo "[GATE FAIL] No changes on '${BRANCH}' relative to '${BASE}'." >&2
  exit 1
fi

VIOLATIONS=()
while IFS= read -r file; do
  [[ -n "$file" && -z "${ALLOWED[$file]:-}" ]] && VIOLATIONS+=("$file")
done <<< "$CHANGED"

if [[ ${#VIOLATIONS[@]} -gt 0 ]]; then
  echo "[GATE FAIL] Out-of-scope file edits:" >&2
  printf '  - %s\n' "${VIOLATIONS[@]}" >&2
  exit 1
fi

# 2. Throwaway checkout of the branch. Cleanup is explicit on every exit path:
# Git for Windows bash can skip EXIT traps, which leaked worktrees.
git worktree prune
TMP=$(mktemp -d)
WT="$TMP/wt"
LOG="$TMP/step.log"
finish() {
  cd "$ROOT"
  git worktree remove --force "$WT" >/dev/null 2>&1 || true
  rm -rf "$TMP"
  exit "$1"
}
git worktree add --detach --quiet "$WT" "$BRANCH" || finish 2
cd "$WT"

run_step() {
  local name="$1" cmd="$2"
  [[ -z "$cmd" ]] && return 0
  if ! (eval "$cmd") >"$LOG" 2>&1; then
    echo "[GATE FAIL] ${name} failed: ${cmd}" >&2
    echo "--- last ${TAIL_LINES} lines ---" >&2
    tail -n "$TAIL_LINES" "$LOG" >&2
    finish 1
  fi
}

# 3. Setup, static, verify (output shown only on failure).
run_step "Setup" "$SETUP_CMD"
run_step "Static check" "$STATIC_CMD"
run_step "Verify" "$VERIFY_CMD"

echo "[GATE PASS] ${BRANCH}: scope, static, verify OK."
finish 0
