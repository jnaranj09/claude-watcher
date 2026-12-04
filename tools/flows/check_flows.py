#!/usr/bin/env python3
"""Flow-docs gate (stdlib only, Python 3.11+). Keeps docs/flows/*.md current with the code.

  python3 check_flows.py [--root DIR] [--base REF] [--baseline-base REF]
  python3 check_flows.py [--root DIR] --write-baseline

Without --base the changes are the working tree vs HEAD (plus untracked files); with --base REF they
are `REF...HEAD`. One line per problem: `flows: <rule>: <path>: <detail>`.
Exit 0 = clean (or no flow docs), 1 = problems, 2 = usage or git error.

--write-baseline: set `uncovered_baseline` in flows.json to every tracked or untracked (not ignored)
source file (matches `source_globs`, no `exclude_globs`) that no flow doc covers; keeps the other keys;
prints the count. Run it once, after the first flow docs exist (adoption). Exit 0.

flows.json keys: `source_globs`, optional `exclude_globs` (tests, fixtures: a matching file is no source
file, so it is never uncovered, never in the baseline and never makes a doc stale), `uncovered_baseline`,
`max_nodes`. Any other key is a parse error.

Rules: stale, fake-touch, broken-ref, mismatch, uncovered, baseline-stale, baseline-grew
(with --baseline-base), too-big, parse.
Skipped in docs/flows/: README.md (any case) and files starting with `_`.
`checked:` format: `YYYY-MM-DD — reason` (separator `—`, `--` or `-`, spaces around it optional; reason required).
A repo with no commit yet (HEAD missing) is compared against git's empty tree: every file counts as new.

Lives next to flowdoc.py (copied together into a repo's tools/flows/).
"""
from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import flowdoc  # noqa: E402

FLOWS_DIR = "docs/flows"
CHECKED_OK = re.compile(r"^\d{4}-\d{2}-\d{2}\s*(?:—|--|-)[\s—-]*[^\s—-]")
CHECKED_FORM = "set front-matter line checked: YYYY-MM-DD — <reason>"


class GitError(Exception):
    pass


def _git(root: Path, *args: str) -> str:
    try:
        p = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
    except OSError as e:
        raise GitError(f"cannot run git: {e}") from e
    if p.returncode != 0:
        raise GitError(f"git {' '.join(args)}: {p.stderr.strip()}")
    return p.stdout


def _parse_name_status(out: str) -> tuple[set[str], set[str]]:
    """Parse `--name-status -z` output. Returns (changed paths, new paths). Renames: both paths changed."""
    tok = out.split("\0")
    changed: set[str] = set()
    new: set[str] = set()
    i = 0
    while i < len(tok) and tok[i]:
        status = tok[i]
        if status[0] in "RC":
            changed.update((tok[i + 1], tok[i + 2]))
            i += 3
        else:
            changed.add(tok[i + 1])
            if status[0] == "A":
                new.add(tok[i + 1])
            i += 2
    return changed, new


def resolve_head(root: Path) -> str:
    """"HEAD", or git's empty tree when the repo has no commit yet. Raises GitError outside a git repo."""
    try:
        _git(root, "rev-parse", "--verify", "--quiet", "HEAD^{commit}")
        return "HEAD"
    except GitError:
        pass
    _git(root, "rev-parse", "--git-dir")  # GitError if not a git repo
    return _git(root, "hash-object", "-t", "tree", "/dev/null").strip()


def changed_files(root: Path, base: str | None, staged: bool = False) -> tuple[set[str], set[str]]:
    """(changed paths, new paths). staged=True: only the index vs HEAD (`git diff --cached`); base is ignored."""
    if staged:
        return _parse_name_status(_git(root, "diff", "--cached", "--name-status", "-z"))
    if base:
        return _parse_name_status(_git(root, "diff", "--name-status", "-z", f"{base}...HEAD"))
    changed, new = _parse_name_status(_git(root, "diff", resolve_head(root), "--name-status", "-z"))
    untracked = {p for p in _git(root, "ls-files", "--others", "--exclude-standard", "-z").split("\0") if p}
    return changed | untracked, new | untracked


def verify_ref(root: Path, ref: str) -> None:
    """Raise GitError if ref is not a commit (bad name, or not fetched e.g. shallow clone)."""
    try:
        _git(root, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
    except GitError as e:
        raise GitError(f"unknown or unfetched git ref '{ref}'") from e


def base_text(root: Path, ref: str, path: str) -> str | None:
    """File content at a VALID ref (call verify_ref first); None when the file is absent there."""
    try:
        return _git(root, "show", f"{ref}:{path}")
    except GitError:
        return None


def staged_text(root: Path, path: str) -> str | None:
    """File content in the index; None when the path is not staged/tracked."""
    try:
        return _git(root, "show", f":{path}")
    except GitError:
        return None


def _norm_mermaid(m: str) -> list[str]:
    return [ln.strip() for ln in m.splitlines() if ln.strip()]


def _covered(path: str, docs: list[flowdoc.FlowDoc]) -> bool:
    return any(flowdoc.glob_match(path, g) for d in docs for g in d.covers)


def load_docs(root: Path) -> tuple[list[flowdoc.FlowDoc], list[str]]:
    """Parse every flow doc in docs/flows/. Returns (docs, parse problem lines)."""
    docs: list[flowdoc.FlowDoc] = []
    problems: list[str] = []
    for p in sorted((root / FLOWS_DIR).glob("*.md")):
        if p.name.lower() == "readme.md" or p.name.startswith("_"):
            continue  # not a flow doc
        rel = f"{FLOWS_DIR}/{p.name}"
        try:
            docs.append(flowdoc.parse(p.read_text(), rel))
        except flowdoc.FlowDocError as e:
            problems.append(f"flows: parse: {rel}: {e.message}")
    return docs, problems


def write_baseline(root: Path) -> tuple[int, list[str]]:
    """Rewrite uncovered_baseline in flows.json. Returns (count written, parse problems; none written if any)."""
    cfg = flowdoc.load_config(root)
    assert cfg is not None
    docs, problems = load_docs(root)
    if problems:
        return 0, problems
    files = {f for f in _git(root, "ls-files", "-z").split("\0") if f}
    files |= {f for f in _git(root, "ls-files", "--others", "--exclude-standard", "-z").split("\0") if f}
    uncovered = sorted(f for f in files
                       if (root / f).is_file()
                       and flowdoc.is_source(f, cfg)
                       and not _covered(f, docs))
    path = root / FLOWS_DIR / "flows.json"
    raw = json.loads(path.read_text())
    raw["uncovered_baseline"] = uncovered
    path.write_text(json.dumps(raw, indent=2) + "\n")
    return len(uncovered), []


def check(root: Path, base: str | None, baseline_base: str | None) -> list[str]:
    cfg = flowdoc.load_config(root)
    assert cfg is not None
    problems: list[str] = []
    ref = base or resolve_head(root)
    if baseline_base == "HEAD":
        baseline_base = resolve_head(root)  # empty tree when no commit yet: flows.json absent there, skipped
    if base:
        verify_ref(root, base)
    if baseline_base and baseline_base != ref:
        verify_ref(root, baseline_base)
    changed, new = changed_files(root, base)

    docs, parse_problems = load_docs(root)
    problems.extend(parse_problems)

    # A file matching exclude_globs (a test, a fixture) is no source file: changing it never makes a doc stale.
    excluded = cfg.get("exclude_globs", [])
    code_changes = sorted(c for c in changed if not c.startswith(FLOWS_DIR + "/")
                          and not any(flowdoc.glob_match(c, g) for g in excluded))
    for d in docs:
        # 1 stale
        if d.path not in changed:
            for c in code_changes:
                if any(flowdoc.glob_match(c, g) for g in d.covers):
                    problems.append(f"flows: stale: {d.path}: {c} changed but the flow doc did not; "
                                    f"update the flow, or if it is still correct {CHECKED_FORM}")
        # 1b fake-touch
        elif d.path not in new:
            old_text = base_text(root, ref, d.path)
            old = None
            if old_text is not None:
                try:
                    old = flowdoc.parse(old_text, d.path)
                except flowdoc.FlowDocError:
                    old = None
            if old is not None:
                same = (_norm_mermaid(old.mermaid) == _norm_mermaid(d.mermaid)
                        and old.refs == d.refs and old.covers == d.covers)
                checked_ok = (d.checked != old.checked and d.checked is not None
                              and CHECKED_OK.match(d.checked) is not None)
                if same and not checked_ok:
                    problems.append(f"flows: fake-touch: {d.path}: diagram, refs and covers are unchanged; "
                                    f"{CHECKED_FORM}")
        # 2 broken-ref
        for r in d.refs.values():
            f = root / r.path
            if not f.is_file():
                problems.append(f"flows: broken-ref: {d.path}: node '{r.node}' file {r.path} does not exist")
                continue
            try:
                text = f.read_text(errors="replace")
            except OSError as e:
                problems.append(f"flows: broken-ref: {d.path}: node '{r.node}' cannot read {r.path}: {e}")
                continue
            if r.symbol not in text:
                problems.append(f"flows: broken-ref: {d.path}: node '{r.node}' symbol '{r.symbol}' not found in {r.path}")
        # 3 mismatch
        for n in d.nodes:
            if n not in d.refs:
                problems.append(f"flows: mismatch: {d.path}: node '{n}' has no ref row")
        for n in d.refs:
            if n not in d.nodes:
                problems.append(f"flows: mismatch: {d.path}: ref row '{n}' has no node in the diagram")
        # 5 too-big
        if len(d.nodes) > cfg["max_nodes"]:
            problems.append(f"flows: too-big: {d.path}: {len(d.nodes)} nodes, max is {cfg['max_nodes']}")

    # 4 uncovered / baseline-stale
    baseline = set(cfg["uncovered_baseline"])
    for c in sorted(new):
        if flowdoc.is_source(c, cfg) and not _covered(c, docs) and c not in baseline:
            problems.append(f"flows: uncovered: {c}: new source file is covered by no flow doc")
    for b in sorted(baseline):
        if not (root / b).is_file():
            problems.append(f"flows: baseline-stale: {b}: listed in uncovered_baseline but the file no longer exists")
        elif any(flowdoc.glob_match(b, g) for g in excluded):
            problems.append(f"flows: baseline-stale: {b}: listed in uncovered_baseline but it matches exclude_globs")
        elif _covered(b, docs):
            problems.append(f"flows: baseline-stale: {b}: listed in uncovered_baseline but a flow doc covers it now")
    if baseline_base:
        old_text = base_text(root, baseline_base, f"{FLOWS_DIR}/flows.json")
        if old_text is not None:  # absent at a valid ref = adoption change: nothing to compare
            try:
                old_raw = json.loads(old_text)
                old_list = old_raw.get("uncovered_baseline", []) if isinstance(old_raw, dict) else []
            except ValueError:
                old_list = []
            for b in sorted(baseline - set(old_list)):
                problems.append(f"flows: baseline-grew: {b}: added to uncovered_baseline since {baseline_base}")
    return problems


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Flow-docs gate")
    ap.add_argument("--root", default=".")
    ap.add_argument("--base")
    ap.add_argument("--baseline-base")
    ap.add_argument("--write-baseline", action="store_true")
    try:
        args = ap.parse_args(argv)
    except SystemExit as e:
        return 2 if e.code else 0
    root = Path(args.root).resolve()
    try:
        if flowdoc.load_config(root) is None:
            print("no flow docs in this repo")
            return 0
        if args.write_baseline:
            n, problems = write_baseline(root)
            for p in problems:
                print(p)
            if problems:
                return 1
            print(f"wrote {n} file(s) to uncovered_baseline in {FLOWS_DIR}/flows.json")
            return 0
        problems = check(root, args.base, args.baseline_base)
    except flowdoc.FlowDocError as e:
        print(f"flows: parse: {e.path}: {e.message}")
        return 1
    except GitError as e:
        print(f"flows: error: {e}", file=sys.stderr)
        return 2
    for p in problems:
        print(p)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
