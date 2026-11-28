#!/usr/bin/env bash
# Zero-token consistency checks between SKILL.md, the scripts, and the manifests.
# Catches drift that would break an install or make the skill call a script
# flag that does not exist. Usage: bash tests/contract.sh (exit 0 = all passed)
set -uo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SKILL="$ROOT/skills/graph-exec/SKILL.md"
SCRIPTS="$ROOT/skills/graph-exec/scripts"
FAILED=0
ok()   { echo "ok   $1"; }
fail() { echo "FAIL $1"; FAILED=$((FAILED + 1)); }
check() { local name="$1"; shift; if "$@" >/dev/null 2>&1; then ok "$name"; else fail "$name"; fi; }

# --- manifests -------------------------------------------------------------
for f in plugin.json package.json .claude-plugin/plugin.json \
         .claude-plugin/marketplace.json .agents/plugins/marketplace.json \
         .antigravity-plugin/plugin.json; do
  check "valid JSON: $f" jq -e . "$ROOT/$f"
done

PKG_V=$(jq -r .version "$ROOT/package.json")
AGY_V=$(jq -r .version "$ROOT/.antigravity-plugin/plugin.json")
[ "$PKG_V" = "$AGY_V" ] && ok "versions agree ($PKG_V)" \
  || fail "package.json ($PKG_V) and .antigravity-plugin ($AGY_V) versions differ"

# --- skill frontmatter -----------------------------------------------------
NAME=$(sed -n 's/^name: *//p' "$SKILL" | head -1)
[ "$NAME" = "graph-exec" ] && ok "skill name is graph-exec" || fail "skill name is '$NAME'"
[ "$(basename "$(dirname "$SKILL")")" = "$NAME" ] \
  && ok "skill folder matches name" || fail "skill folder does not match name"
sed -n '/^description:/,/^---$/p' "$SKILL" | grep -qi 'self-gating' \
  && ok "description announces self-gating" || fail "description lost the self-gating line"

# --- every script flag/subcommand the skill uses exists --------------------
# gate.sh flags used in SKILL.md
for flag in $(grep -oE '^\s+--[a-z]+ ' "$SKILL" | tr -d ' ' | sort -u); do
  grep -qE "^\s+$flag\)" "$SCRIPTS/gate.sh" \
    && ok "gate.sh accepts $flag" || fail "SKILL.md uses $flag but gate.sh does not accept it"
done
# node.sh subcommands used in SKILL.md
for sub in $(grep -oE 'node\.sh [a-z|]+' "$SKILL" | sed 's/node\.sh //' | tr '|' '\n' | sort -u); do
  grep -qE "^\s+$sub\)" "$SCRIPTS/node.sh" \
    && ok "node.sh has '$sub'" || fail "SKILL.md uses node.sh $sub but it does not exist"
done

# --- JSON contracts embedded in the skill must parse -----------------------
N=0
while IFS= read -r block; do
  N=$((N + 1))
  printf '%s' "$block" | jq -e . >/dev/null 2>&1 \
    && ok "JSON contract #$N parses" || fail "JSON contract #$N does not parse"
done < <(awk '/^ *```json/{f=1;b="";next} /^ *```/{if(f){gsub(/\n/," ",b);print b};f=0} f{b=b $0 "\n"}' "$SKILL" | tr -s ' ')
[ "$N" -ge 2 ] && ok "found worker and audit contracts" || fail "expected 2 JSON contracts, found $N"

# --- the triage / abort path must stay in the skill ------------------------
for needle in "Node 0" "On abort" "Re-check triage on the finished plan" "Cap at \*\*5 questions"; do
  grep -qE "$needle" "$SKILL" && ok "skill keeps: $needle" || fail "skill lost: $needle"
done

echo
echo "$FAILED failure(s)"
exit $((FAILED > 0))
