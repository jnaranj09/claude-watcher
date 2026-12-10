# shellcheck shell=bash
# RPMS metrics hooks for a repo's `ci-local` gate (project 9.1; spec "`ci-local` contract (T20)", rulings R2, R4,
# R9). Bootstrap T20 copies this file into the repo as tools/gate/metrics.sh (CI has no ~/.claude). Source it
# after the gate's `cd` to the checkout's toplevel, then extend the gate's ONE existing EXIT trap (never add a
# second `trap ... EXIT`) so it saves the status first and ends like this:
#
#   . tools/gate/metrics.sh
#   trap 'status=$?; trap "" INT TERM; <existing body>; metrics_on_exit "$status"; exit "$status"' EXIT
#   trap 'exit 130' INT; trap 'exit 143' TERM   # bash gives an EXIT trap $? = 0 when a signal stops it
#   metrics_start                       # sets and exports RUN_ID and METRICS_DIR
#   ...                                 # steps write their reports into "$METRICS_DIR"
#   step 'metrics check'; metrics_check # a normal gate step: it blocks
#
# The gate sets METRICS_ALL=1 for `--all`. Nothing here may change the gate's exit status or skip its cleanup
# (invariant M10): metrics_start and metrics_on_exit guard every command and return 0. Safe to source under
# `set -euo pipefail`; every outside variable is read as ${VAR:-}.

# RUN_ID and METRICS_DIR belong to this gate run only: drop any inherited from a parent run, so a gate that exits
# before its own metrics_start never collects or removes the parent's run folder.
unset RUN_ID METRICS_DIR

# metrics_start: RUN_ID=<epoch>-<pid> and METRICS_DIR=$PWD/.metrics/$RUN_ID, exported; the folder is always made.
# Only when ~/.claude/skills/metrics/metrics.py exists (R2): run.json (python3 json.dumps, values as argv) and
# allow.json (a copy of security/allow.json, or []).
metrics_start() {
  local script="${HOME:-}/.claude/skills/metrics/metrics.py"
  local now='' commit='' branch='' dirty=false
  now="$(date +%s 2>/dev/null)" || now=0
  case "$now" in '' | *[!0-9]*) now=0 ;; esac
  RUN_ID="$now-$$"
  METRICS_DIR="$PWD/.metrics/$RUN_ID"
  export RUN_ID METRICS_DIR
  if [ -f "$script" ]; then
    # Read before the run folder exists, so it never counts as an untracked change.
    commit="$(git rev-parse HEAD 2>/dev/null)" || commit=''
    branch="$(git rev-parse --abbrev-ref HEAD 2>/dev/null)" || branch=''
    if [ -n "$(git status --porcelain 2>/dev/null || true)" ]; then dirty=true; fi
  fi
  mkdir -p "$METRICS_DIR" 2>/dev/null || true
  if [ -f "$script" ]; then
    python3 -c '
import json, sys
from datetime import datetime, timezone
run_id, commit, branch, dirty, out = sys.argv[1:6]
info = {"run_id": run_id, "started": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "commit": commit, "branch": branch, "dirty": dirty == "true"}
with open(out, "w", encoding="utf-8") as f:
    f.write(json.dumps(info) + "\n")
' "$RUN_ID" "$commit" "$branch" "$dirty" "$METRICS_DIR/run.json" 2>/dev/null || true
    if [ -f security/allow.json ]; then
      cp security/allow.json "$METRICS_DIR/allow.json" 2>/dev/null || true
    else
      { printf '[]\n' >"$METRICS_DIR/allow.json"; } 2>/dev/null || true
    fi
  fi
  return 0
}

# metrics_check: `metrics.py check .` as a gate step, only when the script exists (so never on CI). Returns its
# exit status (a red check stops a `set -e` gate); 0 when skipped.
metrics_check() {
  local script="${HOME:-}/.claude/skills/metrics/metrics.py"
  local rc=0
  if [ -f "$script" ]; then
    python3 "$script" check . || rc=$?
  fi
  return "$rc"
}

# metrics_on_exit <gate status>: from the EXIT trap. Collects only with METRICS_ALL=1, CI empty and the script
# present, under an outer time limit (a hang the collector's own 20 s budget cannot stop); then removes the run
# folder when RUN_ID is set. Always returns 0.
metrics_on_exit() {
  local script="${HOME:-}/.claude/skills/metrics/metrics.py"
  if [ "${METRICS_ALL:-}" = 1 ] && [ -z "${CI:-}" ] && [ -f "$script" ] && [ -n "${METRICS_DIR:-}" ]; then
    timeout -k 5 25 python3 "$script" collect --repo . --run-dir "$METRICS_DIR" --gate-exit "${1:-}" || true
  fi
  if [ -n "${RUN_ID:-}" ] && [ -n "${METRICS_DIR:-}" ]; then
    rm -rf "${METRICS_DIR:?}" 2>/dev/null || true
  fi
  return 0
}
