#!/usr/bin/env bash
# Worktree lifecycle for graph-exec nodes. Each node gets branch graph/<id>
# and its own checkout outside the repository.
#
#   node.sh start  <id> [base]  create branch + worktree at base (default HEAD), print its path
#   node.sh path   <id>         print the node's worktree path
#   node.sh commit <id>         commit everything in the node's worktree (hooks skipped)
#   node.sh drop   <id>         remove the worktree and delete the branch
#
# Worktrees live in $GRAPH_EXEC_WORKTREES, default <repo-parent>/.graph-exec-<repo-name>.
# Exit: 0 ok, 2 misuse (bad id, unknown base, node exists or missing).
set -euo pipefail

usage() {
  echo "Usage: node.sh start|path|commit|drop <id> [base]" >&2
  exit 2
}

[[ $# -ge 2 ]] || usage
CMD="$1"
ID="$2"
BASE="${3:-HEAD}"
[[ "$ID" =~ ^[a-z0-9_-]+$ ]] || { echo "[NODE ERROR] Invalid id '$ID' (use [a-z0-9_-]+)." >&2; exit 2; }

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "[NODE ERROR] Not inside a git repository." >&2; exit 2; }
DIR="${GRAPH_EXEC_WORKTREES:-$(dirname "$ROOT")/.graph-exec-$(basename "$ROOT")}"
WT="$DIR/$ID"
BRANCH="graph/$ID"
cd "$ROOT"

case "$CMD" in
  start)
    git rev-parse --verify --quiet "${BASE}^{commit}" >/dev/null || { echo "[NODE ERROR] Unknown base: $BASE" >&2; exit 2; }
    if git rev-parse --verify --quiet "refs/heads/$BRANCH" >/dev/null || [[ -e "$WT" ]]; then
      echo "[NODE ERROR] Node '$ID' already exists ($BRANCH, $WT). Run 'drop' first." >&2
      exit 2
    fi
    mkdir -p "$DIR"
    git worktree add --quiet -b "$BRANCH" "$WT" "$BASE"
    echo "$WT"
    ;;
  path)
    echo "$WT"
    ;;
  commit)
    [[ -d "$WT" ]] || { echo "[NODE ERROR] No worktree for '$ID'. Run 'start' first." >&2; exit 2; }
    git -C "$WT" add -A
    if git -C "$WT" diff --cached --quiet; then
      echo "[NODE] Nothing new to commit for '$ID'." >&2
    else
      git -C "$WT" commit --quiet --no-verify -m "graph-exec: $ID"
    fi
    echo "$BRANCH"
    ;;
  drop)
    git worktree remove --force "$WT" >/dev/null 2>&1 || rm -rf "$WT"
    git worktree prune
    git branch -D "$BRANCH" >/dev/null 2>&1 || true
    rmdir "$DIR" 2>/dev/null || true
    echo "[NODE] Dropped '$ID'."
    ;;
  *)
    usage
    ;;
esac
