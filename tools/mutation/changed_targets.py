"""Changed source files for the mutation gate (stdlib only).

  changed_files(root, base) -> list[str]   `git diff --name-only base...HEAD`, kept if it matches a
                                           mutation.json "source_globs" entry and no "exclude_globs"
                                           entry (deleted files dropped). An invalid config raises
                                           ValueError (validate_config)
  scope(tool, files) -> list[str]          what to hand the tool: pit gets `FQCN` and `FQCN$*` (for targetClasses; an
                                           exact name leaves inner classes out) from src/main/java paths, test files
                                           dropped; others get the paths
  CLI: python3 changed_targets.py --root . --base REF --tool pit|stryker   prints the comma-separated scope
                                           (no output = nothing in scope; exit 2 on config/git error)
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path


class GitError(Exception):
    pass


def git(root: Path, *args: str) -> str:
    try:
        p = subprocess.run(["git", *args], cwd=root, capture_output=True, text=True)
    except OSError as e:
        raise GitError(f"cannot run git: {e}") from e
    if p.returncode != 0:
        raise GitError(f"git {' '.join(args)}: {p.stderr.strip()}")
    return p.stdout


def glob_re(glob: str) -> re.Pattern[str]:
    """`**` crosses directories, `*` and `?` do not; `**/` also matches no directory."""
    out, i = "", 0
    while i < len(glob):
        if glob.startswith("**/", i):
            out += "(?:.*/)?"
            i += 3
        elif glob.startswith("**", i):
            out += ".*"
            i += 2
        elif glob[i] == "*":
            out += "[^/]*"
            i += 1
        elif glob[i] == "?":
            out += "[^/]"
            i += 1
        else:
            out += re.escape(glob[i])
            i += 1
    return re.compile(out + r"\Z")


def load_config(root: Path) -> dict:
    p = root / "mutation.json"
    try:
        cfg = json.loads(p.read_text())
    except OSError as e:
        raise ValueError(f"cannot read {p}: {e}") from e
    except ValueError as e:
        raise ValueError(f"{p} is not valid JSON: {e}") from e
    if not isinstance(cfg, dict):
        raise ValueError(f"{p}: expected a JSON object")
    return cfg


ALLOWED_KEYS = ("tool", "source_globs", "exclude_globs", "threshold")


def _globs(cfg: dict, key: str, required: bool) -> list[str]:
    v = cfg.get(key)
    if v is None and not required:
        return []
    if not isinstance(v, list) or (required and not v) or not all(isinstance(g, str) and g for g in v):
        raise ValueError(f"mutation.json: '{key}' must be {'a non-empty ' if required else 'a '}"
                         f"list of non-empty strings")
    return v


def validate_config(cfg: dict) -> None:
    unknown = sorted(set(cfg) - set(ALLOWED_KEYS))
    if unknown:
        raise ValueError(f"mutation.json: unknown key(s) {', '.join(unknown)}; "
                         f"allowed keys: {', '.join(ALLOWED_KEYS)}")
    _globs(cfg, "source_globs", True)
    _globs(cfg, "exclude_globs", False)
    threshold(cfg, "mutation.json")


def threshold(cfg: dict, where: str) -> int:
    """The one home of the threshold rule: an integer 0-100."""
    t = cfg.get("threshold")
    if isinstance(t, bool) or not isinstance(t, int) or not 0 <= t <= 100:
        raise ValueError(f"{where}: 'threshold' must be an integer 0-100")
    return t


def changed_files(root: Path, base: str) -> list[str]:
    cfg = load_config(root)
    validate_config(cfg)
    globs = [glob_re(g) for g in cfg["source_globs"]]
    excl = [glob_re(g) for g in _globs(cfg, "exclude_globs", False)]
    out = git(root, "diff", "--name-only", "--diff-filter=d", "-z", f"{base}...HEAD")
    return sorted(f for f in out.split("\0") if f and any(g.match(f) for g in globs)
                  and not any(g.match(f) for g in excl))


_JAVA = re.compile(r"(?:^|.*/)src/main/java/(.+)\.java\Z")


def scope(tool: str, files: list[str]) -> list[str]:
    if tool != "pit":
        return list(files)
    out: list[str] = []
    for f in files:
        if m := _JAVA.match(f):
            fqcn = m.group(1).replace("/", ".")
            out += [fqcn, fqcn + "$*"]  # an exact class name leaves its inner classes out (pitest.org/quickstart/maven/)
    return out


def main(argv: list[str]) -> int:
    import argparse
    import sys
    ap = argparse.ArgumentParser(description="Print the mutation scope (comma-separated; empty = nothing to mutate)")
    ap.add_argument("--root", default=".")
    ap.add_argument("--base", required=True)
    ap.add_argument("--tool", required=True, choices=["pit", "stryker"])
    try:
        args = ap.parse_args(argv)
        files = changed_files(Path(args.root), args.base)
    except SystemExit as e:
        return 2 if e.code else 0
    except (ValueError, GitError) as e:
        print(f"changed_targets: {e} (see TASKS.md T18)", file=sys.stderr)
        return 2
    s = scope(args.tool, files)
    if s:
        print(",".join(s))
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main(sys.argv[1:]))
