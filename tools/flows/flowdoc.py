#!/usr/bin/env python3
"""Parse one flow doc (docs/flows/<name>.md) into data (stdlib only, Python 3.11+).

A flow doc has three parts: front matter (`flow:`, `covers:` list, optional `checked:`), one
```mermaid flowchart``` block, and a table `| node | what it does | ref |` with `path:symbol` refs.

  parse(text, path)      -> FlowDoc, or raises FlowDocError
  glob_match(path, pat)  -> bool   (`**` = 0+ dirs, `*` / `?` stay inside one path segment)
  load_config(root)      -> dict | None   (docs/flows/flows.json)
  is_source(path, cfg)   -> bool   (matches `source_globs` and no `exclude_globs`)

Imported as a plain module by check_flows.py and flow_diff.py (same folder): no package, no relative imports.
Only `flowchart` / `graph` diagrams are supported; any other diagram type is a FlowDocError.
"""
from __future__ import annotations

import json
import re
from dataclasses import dataclass
from pathlib import Path

DEFAULT_MAX_NODES = 15
CONFIG_KEYS = ("source_globs", "exclude_globs", "uncovered_baseline", "max_nodes")


class FlowDocError(Exception):
    def __init__(self, path: str, message: str):
        super().__init__(f"{path}: {message}")
        self.path = path
        self.message = message


@dataclass(frozen=True)
class Node:
    id: str
    label: str


@dataclass(frozen=True)
class Edge:
    src: str
    dst: str
    label: str  # "" when none


@dataclass(frozen=True)
class Ref:
    node: str
    what: str
    path: str
    symbol: str


@dataclass(frozen=True)
class FlowDoc:
    path: str
    flow: str
    covers: tuple[str, ...]
    checked: str | None
    nodes: dict[str, Node]
    edges: tuple[Edge, ...]  # source order (linkStyle indexes follow it)
    refs: dict[str, Ref]
    mermaid: str  # raw block text


# ---------------------------------------------------------------- front matter

def _strip_comment(s: str) -> str:
    return re.sub(r"\s+#.*$", "", s).strip()


def _front_matter(lines: list[str], path: str) -> tuple[dict[str, str | list[str]], int]:
    """Return (key -> str | list, index of the first line after the closing ---)."""
    if not lines or lines[0].strip() != "---":
        raise FlowDocError(path, "missing front matter (file must start with '---')")
    data: dict[str, str | list[str]] = {}
    key: str | None = None
    for i in range(1, len(lines)):
        raw = lines[i]
        if raw.strip() == "---":
            return data, i + 1
        if not raw.strip() or raw.lstrip().startswith("#"):
            continue
        item = re.match(r"^\s+-\s+(.*)$", raw)
        if item:
            if key is None or not isinstance(data.get(key), list):
                raise FlowDocError(path, f"front matter line {i + 1}: list item without a 'key:' before it")
            data[key].append(_strip_comment(item.group(1)))  # type: ignore[union-attr]
            continue
        kv = re.match(r"^([A-Za-z_][\w-]*):(.*)$", raw)
        if not kv:
            raise FlowDocError(path, f"front matter line {i + 1}: expected 'key: value' or '  - item'")
        key = kv.group(1)
        # `checked:` is free text (a reason may hold ` #123`), so its value keeps any ` #`
        value = kv.group(2).strip() if key == "checked" else _strip_comment(kv.group(2))
        data[key] = value if value else []
    raise FlowDocError(path, "front matter is not closed (missing second '---')")


# -------------------------------------------------------------------- mermaid

_SKIP = re.compile(r"^(subgraph|end|classDef|class|style|linkStyle|click|direction)\b")
# `-` allowed inside an id (Mermaid does); `a-->b` still splits because `-` must be followed by an id char
_ID = re.compile(r"[A-Za-z0-9_]+(?:-[A-Za-z0-9_]+)*")
# (opener, closer), longest openers first
_SHAPES = [("((", "))"), ("[[", "]]"), ("([", "])"), ("[(", ")]"), ("{{", "}}"),
           ("[", "]"), ("(", ")"), ("{", "}"), (">", "]")]
_EDGE_TEXT = re.compile(r"(?:--|-\.|==)\s+(.+?)\s+(?:-->|---|--x|--o|\.->|==>)")
_EDGE_PLAIN = re.compile(r"(?:-\.+-?>?|[-=]{2,}[>xo]?)(?:\s*\|([^|]*)\|)?")


def _unquote(s: str) -> str:
    s = s.strip()
    if len(s) >= 2 and s[0] == s[-1] == '"':
        s = s[1:-1]
    return s.strip()


def _node_group(line: str, pos: int, defs: dict[str, str | None]) -> tuple[list[str], int]:
    """Parse `a[..] & b` at pos. Records labels in defs (None = id only). Returns (ids, new pos)."""
    ids: list[str] = []
    while True:
        while pos < len(line) and line[pos] == " ":
            pos += 1
        m = _ID.match(line, pos)
        if not m:
            return ids, pos
        nid, pos = m.group(0), m.end()
        label: str | None = None
        for opener, closer in _SHAPES:
            if line.startswith(opener, pos):
                start = pos + len(opener)
                if line[start:start + 1] == '"':
                    q = line.find('"', start + 1)
                    end = line.find(closer, q + 1) if q != -1 else -1
                else:
                    end = line.find(closer, start)
                if end == -1:
                    break
                label = _unquote(line[start:end])
                pos = end + len(closer)
                break
        if line.startswith(":::", pos):
            pos += 3
            m2 = _ID.match(line, pos)
            pos = m2.end() if m2 else pos
        ids.append(nid)
        if label is not None:
            if defs.get(nid) is None:
                defs[nid] = label
        else:
            defs.setdefault(nid, None)
        rest = pos
        while rest < len(line) and line[rest] == " ":
            rest += 1
        if line.startswith("&", rest):
            pos = rest + 1
            continue
        return ids, pos


def _statements(line: str) -> list[str]:
    """Split a line on `;` (outside quotes and brackets)."""
    out, cur, depth, quote = [], [], 0, False
    for ch in line:
        if ch == '"':
            quote = not quote
        elif not quote and ch in "[({":
            depth += 1
        elif not quote and ch in "])}":
            depth = max(0, depth - 1)
        if ch == ";" and not quote and depth == 0:
            out.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
    out.append("".join(cur).strip())
    return [x for x in out if x]


def _parse_flowchart(block: str, path: str) -> tuple[dict[str, Node], tuple[Edge, ...]]:
    lines = [ln.strip() for ln in block.splitlines()]
    lines = [ln for ln in lines if ln]
    if not lines or not re.match(r"^(flowchart|graph)\b", lines[0]):
        kind = lines[0].split()[0] if lines else "(empty)"
        raise FlowDocError(path, f"only 'flowchart' / 'graph' diagrams are supported, found '{kind}'")
    defs: dict[str, str | None] = {}
    edges: list[Edge] = []
    for line in lines[1:]:
        for stmt in _statements(line):
            if stmt.startswith("%%") or _SKIP.match(stmt):
                continue
            prev, pos = _node_group(stmt, 0, defs)
            if not prev:
                raise FlowDocError(path, f"cannot parse diagram line: {stmt!r}")
            while True:
                while pos < len(stmt) and stmt[pos] == " ":
                    pos += 1
                if pos >= len(stmt):
                    break
                m = _EDGE_TEXT.match(stmt, pos)
                if not m:
                    m = _EDGE_PLAIN.match(stmt, pos)
                if not m:
                    raise FlowDocError(path, f"cannot parse diagram line (unexpected {stmt[pos:]!r}): {stmt!r}")
                label = (m.group(1) or "").strip()
                nxt, pos = _node_group(stmt, m.end(), defs)
                if not nxt:
                    raise FlowDocError(path, f"cannot parse diagram line (edge without target): {stmt!r}")
                edges.extend(Edge(sx, dx, _unquote(label)) for sx in prev for dx in nxt)
                prev = nxt
    nodes = {nid: Node(nid, lab if lab is not None else nid) for nid, lab in defs.items()}
    return nodes, tuple(edges)


# ------------------------------------------------------------------ ref table

def _cells(line: str) -> list[str]:
    inner = line.strip()
    inner = inner[1:] if inner.startswith("|") else inner
    inner = inner[:-1] if inner.endswith("|") else inner
    return [c.strip() for c in inner.split("|")]


def _parse_refs(lines: list[str], path: str) -> dict[str, Ref]:
    refs: dict[str, Ref] = {}
    seen_header = False
    for ln in lines:
        if not ln.strip().startswith("|"):
            continue
        cells = _cells(ln)
        if not seen_header:
            if cells[0].strip("` ").lower() != "node":
                raise FlowDocError(path, "ref table header must start with 'node' (| node | what it does | ref |)")
            seen_header = True
            continue
        if all(re.fullmatch(r":?-{3,}:?", c) for c in cells if c):
            continue
        if len(cells) < 3:
            raise FlowDocError(path, f"ref table row needs 3 cells (node, what it does, ref): {ln.strip()}")
        node = cells[0].strip("` ")
        ref = cells[2].strip().strip("`").strip()
        if ":" not in ref:
            raise FlowDocError(path, f"ref for node '{node}' must be 'path:symbol', got '{ref}'")
        rpath, symbol = ref.rsplit(":", 1)
        if not rpath.strip() or not symbol.strip():
            raise FlowDocError(path, f"ref for node '{node}' must be 'path:symbol', got '{ref}'")
        if node in refs:
            raise FlowDocError(path, f"node '{node}' has more than one ref row")
        refs[node] = Ref(node, cells[1], rpath.strip(), symbol.strip())
    return refs


# ----------------------------------------------------------------------- API

def parse(text: str, path: str) -> FlowDoc:
    lines = text.splitlines()
    fm, body_start = _front_matter(lines, path)
    flow = fm.get("flow")
    if not isinstance(flow, str) or not flow:
        raise FlowDocError(path, "front matter needs 'flow: <name>'")
    covers = fm.get("covers", [])
    if not isinstance(covers, list):
        raise FlowDocError(path, "'covers:' must be a list ('  - glob' lines)")
    checked = fm.get("checked")
    if isinstance(checked, list):
        raise FlowDocError(path, "'checked:' must be 'checked: <date> — <reason>'")
    body = lines[body_start:]
    start = next((i for i, ln in enumerate(body) if re.match(r"^```mermaid\s*$", ln.strip())), None)
    if start is None:
        raise FlowDocError(path, "no ```mermaid block found")
    end = next((i for i in range(start + 1, len(body)) if body[i].strip() == "```"), None)
    if end is None:
        raise FlowDocError(path, "the ```mermaid block is not closed")
    mermaid = "\n".join(body[start + 1:end])
    nodes, edges = _parse_flowchart(mermaid, path)
    refs = _parse_refs(body[end + 1:], path)
    return FlowDoc(path=path, flow=flow, covers=tuple(covers), checked=checked or None,
                   nodes=nodes, edges=edges, refs=refs, mermaid=mermaid)


def _seg_regex(seg: str) -> str:
    out = []
    for ch in seg:
        out.append("[^/]*" if ch == "*" else "[^/]" if ch == "?" else re.escape(ch))
    return re.sub(r"(?:\[\^/\]\*){2,}", "[^/]*", "".join(out))


def glob_match(path: str, pattern: str) -> bool:
    """Posix glob: `**` segment = 0+ directories (trailing `**` = everything below), `*`/`?` within one segment."""
    segs = pattern.split("/")
    parts = []
    for i, seg in enumerate(segs):
        last = i == len(segs) - 1
        if seg == "**":
            parts.append(".*" if last else "(?:[^/]+/)*")
        else:
            parts.append(_seg_regex(seg) + ("" if last else "/"))
    return re.fullmatch("".join(parts), path) is not None


def load_config(root: Path) -> dict | None:
    """Read <root>/docs/flows/flows.json. None if absent. Fills defaults; raises FlowDocError if invalid
    (an unknown key included). `exclude_globs` is optional and in the result only when the file sets it."""
    p = Path(root) / "docs" / "flows" / "flows.json"
    if not p.is_file():
        return None
    try:
        raw = json.loads(p.read_text())
    except (OSError, ValueError) as e:
        raise FlowDocError(str(p), f"cannot read config: {e}") from e
    if not isinstance(raw, dict):
        raise FlowDocError(str(p), "config must be a JSON object")
    for k in raw:
        if k not in CONFIG_KEYS:
            raise FlowDocError(str(p), f"unknown key '{k}' (allowed: {', '.join(CONFIG_KEYS)})")
    cfg = {
        "source_globs": raw.get("source_globs", []),
        "uncovered_baseline": raw.get("uncovered_baseline", []),
        "max_nodes": raw.get("max_nodes", DEFAULT_MAX_NODES),
    }
    if "exclude_globs" in raw:  # optional: present in the result only when the file sets it
        cfg["exclude_globs"] = raw["exclude_globs"]
    for k in ("source_globs", "uncovered_baseline", "exclude_globs"):
        if k not in cfg:
            continue
        if not isinstance(cfg[k], list) or not all(isinstance(x, str) for x in cfg[k]):
            raise FlowDocError(str(p), f"'{k}' must be a list of strings")
    if not isinstance(cfg["max_nodes"], int) or isinstance(cfg["max_nodes"], bool) or cfg["max_nodes"] < 1:
        raise FlowDocError(str(p), "'max_nodes' must be a positive integer")
    return cfg


def is_source(path: str, cfg: dict) -> bool:
    """A source file for the gate: matches a `source_globs` glob and no `exclude_globs` glob."""
    if any(glob_match(path, g) for g in cfg.get("exclude_globs", [])):
        return False
    return any(glob_match(path, g) for g in cfg["source_globs"])
