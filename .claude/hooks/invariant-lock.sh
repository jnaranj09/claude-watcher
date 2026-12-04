#!/usr/bin/env bash
# PreToolUse hook (invariant lock, layer 1): block the agent from changing an approved invariant test.
#
# - The lock is the manifest docs/agent/invariants.lock, one line per file: `<sha256 hex>  <path>`.
#   The hook reads it AS COMMITTED (`git show HEAD:docs/agent/invariants.lock`), so the lock starts
#   when the owner commits the tests and the manifest. No repo, no HEAD, or no committed manifest: allow.
#   A committed manifest line that is not `<64 lowercase hex>  <path>` blocks every change in that repo
#   (exit 2, the message names the line) until the owner fixes it: a bad line must not unlock a test.
# - The repo is found per target, from the nearest existing folder of the target's resolved path, not
#   from the session folder. A session started above the repo (or in `/`) is still locked. Every
#   enclosing repo is checked (a nested repo, for example after `git init tests/inv`, does not hide the
#   outer repo's lock; a folder where git fails, such as one with a broken `.git` file, is skipped and the
#   walk goes on upward), and `git init` at or under a folder that holds a locked file is blocked.
# - In a repo with a committed manifest the hook also locks itself: `.claude/hooks/invariant-lock.sh`
#   (and the path it runs from, if that is in the repo), `.claude/settings.json` and
#   `.claude/settings.local.json`. The owner edits those files by hand.
# - Blocks (exit 2, message on stderr) any Edit/Write/MultiEdit/NotebookEdit whose path is a listed
#   file or the manifest. Paths are compared as resolved repo-relative paths (`./x`, `a/../x`,
#   symlinks and letter case do not get around the lock).
# - Bash is checked best effort (shlex split, `cd` tracked inside one command line, globs expanded):
#     * exact path: redirects (`>`, `>>`), `tee`, `sed -i`, `perl -i`, `truncate`, `dd of=`;
#     * a path or any folder above a locked file: `rm`, `unlink`, `shred`, the source of `mv`,
#       `find ... -delete`, `git rm|mv|restore|checkout`;
#     * a destination: `cp`, `mv`, `install`, `ln` to a locked path, or into a folder (also `-t`) that
#       would receive a file with a locked name; a recursive `cp -r|-R|-a` or a `mv` of a folder is
#       checked as a whole tree landing at that place (`-T` lands at the destination itself,
#       `cp --parents` at destination/<source as given>);
#     * any path with a `.git` part (file or folder, any tool) at or under a folder that holds a locked
#       file, or in the repo's own `.git/`: a broken or new `.git` there could hide the lock;
#     * the source of a hard link (`ln` without `-s`): a second name for a locked file is blocked, and
#       any target that is an existing hard link to a locked file (same device and inode) is blocked.
#   It does NOT see a write made by a script, an editor, `python -c`, `awk -i inplace`, `git reset`,
#   `git stash`, `git apply`, `rsync`, `tar -x`, `unzip`, `patch`, a variable or command substitution
#   that expands to the path, `eval`, `xargs`, or any command it cannot split. Git commands that move
#   HEAD away from the commit with the manifest (`git checkout|switch --orphan`, `git symbolic-ref`,
#   `git update-ref`) make `git show HEAD:<manifest>` fail, which reads as "no lock" (a direct write
#   to `.git/HEAD` is blocked, see above). A `core.worktree` that points at a
#   subfolder makes git report that subfolder as the top: the walk ends (it never loops) but the manifest
#   paths no longer line up with that top, so the lock reads as "no lock" (residual risk). The hook drops GIT_DIR,
#   GIT_WORK_TREE, GIT_INDEX_FILE and GIT_COMMON_DIR from the environment it gives git.
#   Accepted residual risk: planted bare-repo files (a `HEAD`/`objects`/`refs` set inside a folder, so
#   git treats that folder as a repo) can hide the lock; the CI guard is the second layer. Hard links are matched
#   by inode only against repos the hook has already read in this call (the session folder's repos
#   and the ones the command names). The CI guard (invariant_lock.py) is the second layer for
#   those, but it compares against the WORKING-TREE manifest: a change to the manifest has to be
#   caught in review of the diff (and here, for the tools above).
# - Git errors (for example "dubious ownership") read as "no lock": the hook allows. A missing git or
#   python3 FAILS (exit 2) so the lock never goes quiet by accident. An empty or garbage payload (not
#   JSON, `tool_input` not an object, a path that is not a string) allows: nothing can be known. Any
#   other internal error blocks with exit 2 and says so.
# - Changing an invariant is the repo owner's act: edit the test and the manifest, then commit. A
#   builder blocked here stops and reports; it never works around the hook.
set -uo pipefail

for tool in python3 git; do
  command -v "$tool" >/dev/null 2>&1 || {
    echo "invariant-lock: $tool is not installed, so the lock cannot be checked (TASKS.md T19)" >&2
    exit 2
  }
done

PAYLOAD=$(cat)
HOOK_PATH="${BASH_SOURCE[0]}"
export PAYLOAD HOOK_PATH

read -r -d '' CODE <<'PY'
import glob, json, os, posixpath, re, shlex, subprocess, sys

MANIFEST = "docs/agent/invariants.lock"
LINE = re.compile(r"^([0-9a-f]{64})  (\S.*)$")  # same string as invariant_lock.py LINE (a test checks)
SELF_LOCKED = (".claude/hooks/invariant-lock.sh", ".claude/settings.json", ".claude/settings.local.json")
WRAPPERS = {"sudo", "env", "command", "nohup", "time", "nice", "exec", "builtin"}
SEPARATORS = {";", "&&", "||", "|", "&", "|&", "(", ")", "\n"}
REDIRECTS = {">", ">>", ">|", "&>", "&>>"}
GIT_PATH_CMDS = {"rm", "mv", "restore", "checkout"}
GIT_INIT_VALUE_OPTS = {"-b", "--initial-branch", "--template", "--separate-git-dir", "--object-format",
                       "--ref-format"}
_TOPS, _LOCKS, _INODES = {}, {}, {}


class BadManifest(Exception):
    pass


GIT_ENV_DROP = ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE", "GIT_COMMON_DIR")


def git(d, *args):
    # The caller's GIT_DIR / GIT_WORK_TREE / ... are dropped: the hook reads each repo on disk, not
    # whatever the environment points git at.
    env = {k: v for k, v in os.environ.items() if k not in GIT_ENV_DROP}
    r = subprocess.run(["git", "-C", d, *args], capture_output=True, text=True, env=env)
    return r.stdout if r.returncode == 0 else None


def norm(p):
    p = posixpath.normpath(p.replace("\\", "/"))
    return p[2:] if p.startswith("./") else p


def top_of(d):
    if d not in _TOPS:
        out = git(d, "rev-parse", "--show-toplevel")
        _TOPS[d] = os.path.realpath(out.strip()) if out and out.strip() else None
    return _TOPS[d]


def locked_of(top):
    """The casefolded repo-relative locked paths of the repo at `top`, or None when it has no committed
    manifest. Raises BadManifest on a committed line that does not match LINE."""
    if top not in _LOCKS:
        text = git(top, "show", "HEAD:" + MANIFEST)
        if text is None:
            _LOCKS[top] = None
        else:
            s = {MANIFEST.casefold(), *(p.casefold() for p in SELF_LOCKED)}
            me = os.path.realpath(os.environ.get("HOOK_PATH", ""))
            if os.environ.get("HOOK_PATH") and (me + "/").startswith(top.rstrip("/") + "/"):
                s.add(norm(os.path.relpath(me, top)).casefold())
            for n, raw in enumerate(text.splitlines(), 1):
                if not raw.strip():
                    continue
                m = LINE.match(raw)
                if not m:
                    raise BadManifest(f"{top}/{MANIFEST}:{n} (committed) is not `<64 lowercase hex>  <path>`: "
                                      f"{raw!r}")
                s.add(norm(m.group(2)).casefold())
            _LOCKS[top] = s
            ids = set()
            for rel in s:
                try:
                    st = os.stat(os.path.join(top, rel))
                    ids.add((st.st_dev, st.st_ino))
                except OSError:
                    pass
            _INODES[top] = ids
    return _LOCKS[top]


def enclosing_locks(d):
    """(top, locked set) for every enclosing repo of folder d that has a committed manifest, inner first.
    A folder where git fails (for example a broken `.git` file) does not stop the walk: it goes on from the
    parent folder, so an outer repo's lock is still read."""
    out, seen = [], set()
    while d not in seen:
        seen.add(d)
        top = top_of(d)
        if top:
            locked = locked_of(top)
            if locked and all(t != top for t, _ in out):
                out.append((top, locked))
            if (d + "/").startswith(top.rstrip("/") + "/"):
                d = top  # only jump to a top that is d or above it; the walk always moves strictly up
        parent = os.path.dirname(d)
        if parent == d:
            break
        d = parent
    return out


def same_inode(real):
    """The locked file `real` is a hard link to (same device and inode), from repos read so far."""
    try:
        st = os.stat(real)
    except OSError:
        return None
    if st.st_nlink < 2:
        return None
    for top, ids in _INODES.items():
        if (st.st_dev, st.st_ino) in ids:
            for rel in sorted(_LOCKS[top]):
                try:
                    if os.path.samefile(os.path.join(top, rel), real):
                        return rel
                except OSError:
                    pass
    return None


def hit(mode, path, base):
    """The repo-relative locked path this target touches, or None.
    mode: exact | tree (the path or a folder above a locked file) | init (`git init` there would make a
    nested repo over a locked file: tree, or the path is at or under a folder holding a locked file)."""
    if not path:
        return None
    full = path if os.path.isabs(path) else os.path.join(base, path)
    cands = [full]
    if re.search(r"[*?\[]", full):
        cands += glob.glob(full)
    for c in cands:
        real = os.path.realpath(c)
        d = real
        while not os.path.isdir(d) and d != os.path.dirname(d):
            d = os.path.dirname(d)
        for top, locked in enclosing_locks(d):
            rel = os.path.relpath(real, top)
            if rel == ".." or rel.startswith("../"):
                continue
            rel = norm(rel).casefold()
            parts = rel.split("/")
            if ".git" in parts:  # a `.git` at or under a locked folder (or the repo's own) can hide the lock
                at = "/".join(parts[:parts.index(".git")]) or "."
                for l in sorted(locked):
                    folder = posixpath.dirname(l)
                    if (at == "." or l.startswith(at + "/") or
                            (folder and (at == folder or at.startswith(folder + "/")))):
                        return f"{l} (via a .git path at {at})"
            if mode == "exact":
                if rel in locked:
                    return rel
            else:
                for l in sorted(locked):
                    if rel == "." or l == rel or l.startswith(rel + "/"):
                        return l
                    folder = posixpath.dirname(l)
                    if mode == "init" and folder and (rel == folder or rel.startswith(folder + "/")):
                        return l
        alias = same_inode(real)
        if alias:
            return alias
    return None


def split_segments(command):
    lex = shlex.shlex(command, posix=True, punctuation_chars=True)
    lex.whitespace_split = True
    segs, cur = [], []
    for tok in lex:
        if tok in SEPARATORS:
            if cur:
                segs.append(cur)
            cur = []
        else:
            cur.append(tok)
    if cur:
        segs.append(cur)
    return segs


def split_target_dir(args):
    """(sources-and-dest plain args, -t dir or None) for cp/mv/install/ln."""
    plain, tdir, i = [], None, 0
    while i < len(args):
        a = args[i]
        if a in ("-t", "--target-directory") and i + 1 < len(args):
            tdir, i = args[i + 1], i + 2
            continue
        if a.startswith("--target-directory="):
            tdir = a.split("=", 1)[1]
        elif a == "--":
            plain += args[i + 1:]
            break
        elif not a.startswith("-"):
            plain.append(a)
        i += 1
    return plain, tdir


def dest_checks(plain, tdir, cwd, tree=False, no_target=False, parents=False):
    """Checks for the destination of cp/mv: the path itself, and what a folder would receive.
    tree=True (a recursive copy, or a folder moved): what lands there is a whole tree.
    no_target (-T): the source lands AT dest, never inside it. parents (cp --parents): a source lands at
    dest/<source as given>."""
    out = []
    if tdir is not None:
        dest, srcs = tdir, plain
    elif plain:
        dest, srcs = plain[-1], plain[:-1]
    else:
        return out
    mode = "tree" if tree else "exact"
    if no_target and tdir is None:
        return [(mode, dest, cwd)]
    full = dest if os.path.isabs(dest) else os.path.join(cwd, dest)
    into = tdir is not None or dest.endswith("/") or os.path.isdir(full)
    out.append(("exact" if into else mode, dest, cwd))
    if parents:
        out += [(mode, os.path.join(dest, s.lstrip("/")), cwd) for s in srcs]
    elif into:
        out += [(mode, os.path.join(dest, posixpath.basename(s.rstrip("/"))), cwd) for s in srcs]
    return out


def has_flag(args, short, longs):
    """True if a short option letter in `short` (also inside a bundle like -rf) or a long option is set.
    A long option may be abbreviated like GNU getopt: `--par` matches `--parents`. An ambiguous prefix
    also matches (over-blocking, fail safe)."""
    for a in args:
        if a == "--":
            break
        if a.startswith("--"):
            name = a[2:].split("=", 1)[0]
            if name and any(l[2:].startswith(name) for l in longs):
                return True
        elif a.startswith("-") and any(ch in short for ch in a[1:]):
            return True
    return False


def checks_for(command, cwd, depth=0):
    """(mode, path, base) targets a shell command may write (best effort, see the header)."""
    out = []
    try:
        segs = split_segments(command)
    except ValueError:
        return out
    for toks in segs:
        for i, t in enumerate(toks):
            if t in REDIRECTS and i + 1 < len(toks):
                out.append(("exact", toks[i + 1], cwd))
        words = [t for i, t in enumerate(toks)
                 if not (t in REDIRECTS or t.startswith(">") or t == "<" or (i and toks[i - 1] in REDIRECTS | {"<"}))]
        while words and (words[0] in WRAPPERS or re.match(r"^\w+=", words[0])):
            words = words[1:]
        if not words:
            continue
        cmd, args = posixpath.basename(words[0]), words[1:]
        plain = [a for a in args if not a.startswith("-")]
        if cmd in ("cd", "pushd"):
            if plain and plain[0] != "-":
                cwd = os.path.join(cwd, os.path.expanduser(plain[0]))
        elif cmd in ("bash", "sh", "zsh", "dash") and depth < 3 and "-c" in args:
            k = args.index("-c")
            if k + 1 < len(args):
                out += checks_for(args[k + 1], cwd, depth + 1)
        elif cmd == "tee":
            out += [("exact", a, cwd) for a in plain]
        elif cmd in ("sed", "perl", "ruby") and any(
                a == "--in-place" or a.startswith("--in-place=") or
                (a.startswith("-") and not a.startswith("--") and "i" in a[1:]) for a in args):
            out += [("exact", a, cwd) for a in plain]
        elif cmd == "mv":
            p, tdir = split_target_dir(args)
            srcs = p if tdir is not None else p[:-1]
            folder = any(os.path.isdir(a if os.path.isabs(a) else os.path.join(cwd, a)) for a in srcs)
            out += [("tree", a, cwd) for a in srcs] + dest_checks(
                p, tdir, cwd, tree=folder, no_target=has_flag(args, "T", {"--no-target-directory"}))
        elif cmd == "cp":
            p, tdir = split_target_dir(args)
            out += dest_checks(p, tdir, cwd, tree=has_flag(args, "rRa", {"--recursive", "--archive"}),
                               no_target=has_flag(args, "T", {"--no-target-directory"}),
                               parents=has_flag(args, "", {"--parents"}))
        elif cmd == "install":
            p, tdir = split_target_dir(args)
            out += dest_checks(p, tdir, cwd)
        elif cmd == "ln":
            p, tdir = split_target_dir(args)
            out += dest_checks(p, tdir, cwd)
            if not has_flag(args, "s", {"--symbolic"}):  # a hard link is a second name for the same bytes
                srcs = p if (tdir is not None or len(p) == 1) else p[:-1]
                out += [("exact", a, cwd) for a in srcs]
        elif cmd in ("rm", "unlink", "shred", "truncate"):
            out += [("tree", a, cwd) for a in plain]
        elif cmd == "dd":
            out += [("exact", a[3:], cwd) for a in args if a.startswith("of=")]
        elif cmd == "find" and ("-delete" in args or ("-exec" in args and "rm" in args)):
            roots = []
            for a in args:
                if a.startswith("-") or a in ("(", "!"):
                    break
                roots.append(a)
            out += [("tree", a, cwd) for a in (roots or ["."])]
        elif cmd == "git":
            gcwd, i = cwd, 0
            while i < len(args) and args[i].startswith("-"):
                if args[i] == "-C" and i + 1 < len(args):
                    gcwd = os.path.join(gcwd, args[i + 1])
                i += 2 if args[i] in ("-C", "-c") else 1
            if i < len(args) and args[i] == "init":
                rest, k, target = args[i + 1:], 0, None
                while k < len(rest):
                    if rest[k] in GIT_INIT_VALUE_OPTS:
                        k += 2
                        continue
                    if not rest[k].startswith("-"):
                        target = rest[k]
                        break
                    k += 1
                out.append(("init", target or ".", gcwd))
            elif i < len(args) and args[i] in GIT_PATH_CMDS:
                rest = args[i + 1:]
                if args[i] == "checkout" and "--" in rest:
                    rest = rest[rest.index("--") + 1:]
                out += [("tree", a, gcwd) for a in rest if a != "--" and not a.startswith("-")]
    return out


def main():
    try:
        data = json.loads(os.environ.get("PAYLOAD", ""))
        tool = data.get("tool_name", "")
        ti = data.get("tool_input")
        cwd = data.get("cwd")
    except (ValueError, AttributeError):
        return 0
    if not isinstance(tool, str) or not isinstance(ti, dict):
        return 0
    if not isinstance(cwd, str) or not cwd:
        cwd = os.getcwd()
    if tool in ("Edit", "Write", "MultiEdit", "NotebookEdit"):
        p = ti.get("file_path") if "file_path" in ti else ti.get("notebook_path")
        if not isinstance(p, str):
            return 0
        checks = [("exact", p, cwd)]
    elif tool == "Bash":
        c = ti.get("command")
        if not isinstance(c, str):
            return 0
        checks = checks_for(c, cwd)
    else:
        return 0
    try:  # read the session folder's locks up front, for the hard-link check
        enclosing_locks(cwd if os.path.isdir(cwd) else "/")
    except BadManifest:
        pass  # raised again below if a target is in that repo
    for mode, path, base in checks:
        found = hit(mode, path, base)
        if found:
            print(f"invariant-lock: {path} touches {found}, a locked invariant test (or the manifest) "
                  f"listed in {MANIFEST}. Do not change it. Stop and report which invariant blocks the "
                  "work; only the repo owner edits the test and the manifest, then commits.",
                  file=sys.stderr)
            return 2
    return 0


try:
    code = main()
except BadManifest as e:
    print(f"invariant-lock: {e}. A manifest line the hook cannot read must not unlock a test, so every "
          "change in this repo is blocked. Stop and report; only the repo owner fixes the manifest and "
          "commits.", file=sys.stderr)
    code = 2
except Exception as e:  # a hook bug must not read as "no lock"
    print(f"invariant-lock: internal error ({type(e).__name__}: {e}); blocking so the lock does not "
          "go quiet. Report this to the repo owner.", file=sys.stderr)
    code = 2
sys.exit(code)
PY

python3 -c "$CODE"
