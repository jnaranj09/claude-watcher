#!/usr/bin/env python3
"""The diff base of a CI run, for the changed-code gates in .github/workflows/ci.yml (`flow-docs`,
`mutation-run`, `mutation-gate`). Stdlib only; needs git and a full-history checkout.

  python3 tools/ci/diff_base.py base         -> the commit the change is diffed against
  python3 tools/ci/diff_base.py config-ref   -> the ref whose config (`mutation.json`, flows.json
                                                baseline) is "as it was before this change"

Reads GITHUB_EVENT_NAME and the event file GITHUB_EVENT_PATH (so the workflow needs no expression).
  pull_request: base = the PR's base SHA; config-ref = origin/<GITHUB_BASE_REF> (the target branch).
  push:         base = config-ref = the event's `before` SHA, the branch tip before this push.
                Falls back to HEAD~1 (says so on stderr) when `before` is all zeros (the first push
                of a branch) or is not in the clone (a force push dropped it from history).
Any other event, or a missing value, exits 2.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(["git", *args], capture_output=True, text=True)


def _has_commit(sha: str) -> bool:
    return _git("cat-file", "-e", f"{sha}^{{commit}}").returncode == 0


def _parent_of_head() -> str:
    p = _git("rev-parse", "--verify", "HEAD~1")
    if p.returncode != 0:
        raise ValueError(f"no HEAD~1 to fall back to: {p.stderr.strip()}")
    return p.stdout.strip()


def resolve(event_name: str, event: dict, base_ref: str) -> tuple[str, str]:
    """(base, config-ref) for one event."""
    if event_name == "pull_request":
        sha = event.get("pull_request", {}).get("base", {}).get("sha")
        if not sha or not base_ref:
            raise ValueError("pull_request event without base sha or GITHUB_BASE_REF")
        return sha, f"origin/{base_ref}"
    if event_name == "push":
        before = event.get("before") or ""
        if before.strip("0") and _has_commit(before):
            return before, before
        why = ("no `before` commit (first push of the branch)" if not before.strip("0")
               else f"`before` {before} is not in history (force push)")
        parent = _parent_of_head()
        print(f"diff_base: {why}; using HEAD~1 = {parent}", file=sys.stderr)
        return parent, parent
    raise ValueError(f"unsupported event '{event_name}' (pull_request or push only)")


def main(argv: list[str]) -> int:
    if len(argv) != 1 or argv[0] not in ("base", "config-ref"):
        print("usage: diff_base.py base|config-ref", file=sys.stderr)
        return 2
    try:
        with open(os.environ["GITHUB_EVENT_PATH"]) as f:
            event = json.load(f)
        base, config_ref = resolve(os.environ.get("GITHUB_EVENT_NAME", ""), event,
                                   os.environ.get("GITHUB_BASE_REF", ""))
    except (KeyError, OSError, ValueError) as e:
        print(f"diff_base: error: {e}", file=sys.stderr)
        return 2
    print(base if argv[0] == "base" else config_ref)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
