#!/usr/bin/env bash
# The local CI gate: `npm run gate:ci [-- flags]`. It runs the checks of CI's `gate` job, in the same
# order, so a push never waits on GitHub to learn what this machine could have said in minutes. CI's
# `gate` job calls this script and nothing else (guard `tests/main/ciParity.guard.test.ts`), so the
# two cannot drift. The git `pre-push` hook (`.githooks/pre-push`) runs it with `--all`.
#
#   (always)    typecheck, lint, test:coverage, the CRAP budget against main's pins, flow docs, build
#   --security  the scans (`npm run security`; needs Docker)      — CI job `security`
#   --mutation  the mutation gate on the changed files            — CI jobs `mutation-run` + `-gate`
#   --mobile    the phone app's typecheck, lint and tests          — CI job `mobile` (not Gradle)
#   --all       all three
#
# It checks the working tree as it is (HEAD plus any uncommitted change), not only the commits a push
# sends: commit or stash first for a clean answer.
#
# CI-only, never here: `dast` (~9 min, a ZAP container and a throwaway app) and the phone's Gradle
# build (~19 min, the Android SDK). Fails on the first red step and names it.
#
# The base for the changed-code checks is the merge base with origin/main, the branch a pull request
# targets. In CI's `gate` job the clone is shallow and has no merge base: the job sets
# GATE_CI_SKIP_FLOWS=1, because CI's own `flow-docs` job runs that check on the full history.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"

security=0
mutation=0
mobile=0
for arg in "$@"; do
  case "$arg" in
    --security) security=1 ;;
    --mutation) mutation=1 ;;
    --mobile) mobile=1 ;;
    --all) security=1 mutation=1 mobile=1 ;;
    *)
      echo "gate:ci: unknown flag '$arg' (use --security, --mutation, --mobile or --all)" >&2
      exit 2
      ;;
  esac
done

current=''
base_allow=''
step() {
  current="$1"
  printf '\n[gate:ci] %s\n' "$1"
}
# On every exit: name the red step, and remove the temp copy of main's pins (a red CRAP step exits
# before the line that would).
trap 'status=$?; rm -f "$base_allow"; if [ "$status" -ne 0 ]; then printf "\n[gate:ci] RED at: %s (exit %s)\n" "$current" "$status" >&2; fi' EXIT

step 'fetch origin/main'
# A shallow clone (CI) fetches one commit; a full clone must stay full (--depth would make it shallow).
# The refspec names `origin/main` itself: a single-branch clone's plain fetch writes only FETCH_HEAD,
# and every later step reads `origin/main`.
if [ "$(git rev-parse --is-shallow-repository)" = true ]; then
  git fetch --no-tags --depth=1 origin +refs/heads/main:refs/remotes/origin/main
else
  git fetch --no-tags origin +refs/heads/main:refs/remotes/origin/main
fi
git rev-parse --verify -q origin/main >/dev/null || {
  echo '[gate:ci] origin/main is missing after the fetch' >&2
  exit 1
}

step 'typecheck'
npm run -s typecheck

step 'lint'
npm run -s lint

step 'test:coverage'
npm run -s test:coverage

step 'CRAP budget'
# Main's pins are the base: a new entry or a higher pin fails. Only while main has no list (the
# change that brings it) is the branch's own list the base; any other read failure is red.
base_allow="$(mktemp)"
if git cat-file -e origin/main:crap-allow.json 2>/dev/null; then
  git show origin/main:crap-allow.json >"$base_allow"
else
  echo '[gate:ci] main has no crap-allow.json yet: the branch list is the base'
  cp crap-allow.json "$base_allow"
fi
npm run -s crap -- --base-allow "$base_allow"

if [ "${GATE_CI_SKIP_FLOWS:-}" = 1 ]; then
  echo '[gate:ci] flow docs: skipped (GATE_CI_SKIP_FLOWS=1; CI runs its own flow-docs job)'
else
  step 'flow docs'
  base="$(git merge-base HEAD origin/main)"
  python3 tools/flows/check_flows.py --base "$base" --baseline-base origin/main
fi

step 'build'
npm run -s build

if [ "$mutation" = 1 ]; then
  step 'mutation gate'
  base="$(git merge-base HEAD origin/main)"
  # A report from an earlier run must not stand in for this one.
  rm -f reports/mutation/mutation.json
  scope="$(python3 tools/mutation/changed_targets.py --root . --base "$base" --tool stryker)"
  if [ -n "$scope" ]; then
    npx stryker run --mutate "$scope" --reporters json,clear-text
  fi
  python3 tools/mutation/mutation_gate.py --base "$base" --report reports/mutation/mutation.json --target-config-ref origin/main
fi

if [ "$security" = 1 ]; then
  step 'security scans'
  npm run -s security
fi

if [ "$mobile" = 1 ]; then
  step 'mobile typecheck, lint, tests'
  if [ ! -d mobile/node_modules ]; then
    echo '[gate:ci] mobile/node_modules is missing: run `npm ci` in mobile/ first' >&2
    exit 1
  fi
  (cd mobile && npm run -s typecheck && npm run -s lint && npm test)
fi

current='done'
printf '\n[gate:ci] GREEN\n'
