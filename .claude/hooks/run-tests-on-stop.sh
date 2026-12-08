#!/usr/bin/env bash
# Stop hook (principle P1): the turn cannot end with red tests.
#
# - Runs the project's test command from the repo root, whatever folder the agent is in.
# - Red tests: exit 2, so the test output goes back to the agent and the turn continues.
# - When the payload says `"stop_hook_active": true` this stop was already blocked once: stand down
#   (exit 0) so a test the agent cannot fix never loops forever. The red result is still in the
#   transcript, and the agent must report it.
# - Skips the run when the working tree is unchanged since the last GREEN run: code that was green
#   is still green, so a chat-only turn costs nothing. The fingerprint is HEAD, `git status`, the
#   diff of tracked files against HEAD and the hash of every untracked, non-ignored file. Only a
#   green run saves it, in this worktree's own git dir (never tracked). A red run saves nothing, so
#   the next stop runs the suite again.
set -uo pipefail

cd "$(dirname "$0")/../.." || exit 2

PAYLOAD=$(cat)
if printf '%s' "$PAYLOAD" | grep -q '"stop_hook_active"[[:space:]]*:[[:space:]]*true'; then
  exit 0
fi

fingerprint() {
  {
    git rev-parse HEAD
    git status --porcelain=v1 --untracked-files=all
    git diff HEAD --binary
    git ls-files -z --others --exclude-standard | xargs -0 -r sha256sum
  } 2>/dev/null | sha256sum | cut -d' ' -f1
}

STAMP=""
FP=""
if GIT_DIR_PATH=$(git rev-parse --absolute-git-dir 2>/dev/null); then
  STAMP="$GIT_DIR_PATH/claude-tests-green"
  FP=$(fingerprint)
  if [ -n "$FP" ] && [ -f "$STAMP" ] && [ "$(cat "$STAMP" 2>/dev/null)" = "$FP" ]; then
    exit 0
  fi
fi

OUT=$(npm test 2>&1)
CODE=$?
if [ "$CODE" -ne 0 ]; then
  [ -n "$STAMP" ] && rm -f "$STAMP"
  printf '%s\n' "$OUT" | tail -n 60 >&2
  echo "run-tests-on-stop: tests are red (exit $CODE). Fix them, or report them as red; never skip or loosen a test." >&2
  exit 2
fi
[ -n "$STAMP" ] && [ -n "$FP" ] && printf '%s\n' "$FP" >"$STAMP"
exit 0
