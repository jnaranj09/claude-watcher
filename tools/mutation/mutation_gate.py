#!/usr/bin/env python3
"""Mutation gate (stdlib only, Python 3.11+). Hard CI gate on changed code.

  python3 mutation_gate.py --root DIR --base REF --report PATH [--tool T] [--target-config-ref REF]
                          [--count-out FILE]

Reads DIR/mutation.json: {"tool": "pit|stryker|mutmut|gremlins", "source_globs": [...],
"exclude_globs": [...] (optional), "threshold": 0-100}. Other keys are an error.
--tool overrides the config's tool. Files changed in `REF...HEAD` that match source_globs and no
exclude_globs are the scope. Changed files with no mutant in the report print as `uncovered: <file>`.
score = killed / (killed + survived + no_coverage) * 100 over mutants on those files; timeout counts as killed.
Prints surviving mutants as `file:line mutator` (the QA reviewer reads this), then one summary line.

--target-config-ref REF: the threshold must not be lower than mutation.json at REF (ratchet).
Absent at REF = adoption change, skipped.

Exit 0 = score >= threshold (or nothing changed), 1 = below threshold or threshold lowered,
2 = config, report, tool or git error (a missing or unparseable report is never "0 survivors").
No changed source files in scope = exit 0. A valid report with no mutants on the changed source files
(an interface, a constants class) prints `uncovered: <file>` per file and a warning, exit 0.

--count-out FILE (bootstrap T20, RPMS metric `mutation.score`): when a score is computed (exit 0 or 1),
write {"value": <score in %>, "total": <mutants scored>} to FILE. When nothing is scored ("no changed
source files", or no mutants on the changed source files) write `mutation.score.skipped` beside FILE
instead, holding one line of reason. Nothing is written on exit 2 or a lowered threshold. A file that
cannot be written is exit 2. Exit codes and output are otherwise the same with or without it.

Mutant path matching: a mutant file matches a changed file when equal or when the changed path ends
with "/" + mutant file (PIT reports package path + basename, e.g. com/x/Order.java).
Lives with adapters.py and changed_targets.py (copied together into a repo's tools/mutation/).
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import adapters  # noqa: E402
import changed_targets as ct  # noqa: E402

T18 = "see TASKS.md T18"


def _matches(mutant_file: str, changed: list[str]) -> bool:
    mf = mutant_file.removeprefix("./")
    return any(c == mf or c.endswith("/" + mf) for c in changed)


def _write(path: Path, text: str) -> None:
    try:
        path.write_text(text, encoding="utf-8")
    except OSError as e:
        raise ValueError(f"cannot write --count-out report {path}: {e}") from e


def _skipped(count_out: str | None, reason: str) -> None:
    """The `<metric id>.skipped` marker beside the --count-out file: the producer ran, nothing to measure."""
    if count_out:
        _write(Path(count_out).parent / "mutation.score.skipped", reason + "\n")


def main(argv: list[str]) -> int:
    ap = argparse.ArgumentParser(description="Mutation gate")
    ap.add_argument("--root", default=".")
    ap.add_argument("--base", required=True)
    ap.add_argument("--report", required=True)
    ap.add_argument("--tool")
    ap.add_argument("--target-config-ref")
    ap.add_argument("--count-out")
    try:
        args = ap.parse_args(argv)
    except SystemExit as e:
        return 2 if e.code else 0
    root = Path(args.root).resolve()
    try:
        cfg = ct.load_config(root)
        ct.validate_config(cfg)
        threshold = ct.threshold(cfg, "mutation.json")
        tool = args.tool or cfg.get("tool")
        if not tool:
            raise ValueError("no tool: pass --tool or set 'tool' in mutation.json")

        if args.target_config_ref:
            ref = args.target_config_ref
            try:
                ct.git(root, "rev-parse", "--verify", "--quiet", f"{ref}^{{commit}}")
            except ct.GitError as e:
                raise ValueError(f"ref not found: {ref}") from e
            try:
                old_text = ct.git(root, "show", f"{ref}:mutation.json")
            except ct.GitError:
                old_text = None  # absent at ref: adoption change
            if old_text is not None:
                try:
                    old = ct.threshold(json.loads(old_text), f"mutation.json at {ref}")
                except ValueError as e:
                    raise ValueError(f"cannot read threshold at {ref}: {e}") from e
                if threshold < old:
                    print(f"mutation: threshold lowered: {threshold} < {old} at {ref}; only a person raises it")
                    return 1

        changed = ct.changed_files(root, args.base)
        if not changed:
            _skipped(args.count_out, "no changed source files")
            print("mutation: no changed source files; nothing to score")
            return 0

        report = Path(args.report)
        if not report.is_file():
            raise ValueError(f"report {report} not found: the tool did not run or wrote elsewhere; {T18}")
        mutants, dropped = adapters.parse_report(tool, report)
    except (ValueError, ct.GitError) as e:
        msg = str(e)
        print(f"mutation: error: {msg}{'' if 'T18' in msg else f' ({T18})'}", file=sys.stderr)
        return 2

    mine = [m for m in mutants if _matches(m.file, changed)]
    survivors = [m for m in mine if m.status in ("survived", "no_coverage")]
    killed = len(mine) - len(survivors)
    try:
        if not mine:
            _skipped(args.count_out, "no mutants on the changed source files")
        elif args.count_out:
            _write(Path(args.count_out), json.dumps({"value": 100.0 * killed / len(mine), "total": len(mine)}) + "\n")
    except ValueError as e:
        print(f"mutation: error: {e} ({T18})", file=sys.stderr)
        return 2
    if dropped:
        print(f"mutation: dropped {dropped} mutant(s) in the whole report with an invalid status (not counted; the score line covers changed files only)")
    for m in sorted(survivors, key=lambda m: (m.file, m.line, m.mutator)):
        print(f"{m.file}:{m.line} {m.mutator}")
    for c in changed:
        if not any(_matches(m.file, [c]) for m in mine):
            print(f"uncovered: {c}")
    if not mine:
        print(f"mutation: warning: the report has no mutants on the {len(changed)} changed source file(s) "
              f"(nothing to mutate, or a mis-scoped run: check {T18}); nothing scored")
        return 0
    score = 100.0 * killed / len(mine)
    ok = score >= threshold
    print(f"mutation: {'ok' if ok else 'below threshold'}: score {score:.1f} "
          f"({killed} killed of {len(mine)}), threshold {threshold}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
