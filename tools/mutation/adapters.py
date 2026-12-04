"""Mutation report adapters (stdlib only). Turn a tool's report into normalized Mutant rows.

  parse(tool, path) -> list[Mutant]      tool in {"pit", "stryker", "mutmut", "gremlins"}

Status is one of killed | survived | no_coverage | timeout. Not-yet-run mutants (PIT NOT_STARTED and
STARTED, Stryker Pending) count as no_coverage: a run that stopped early must not score well. Only the
known invalid outcomes are dropped and counted (PIT NON_VIABLE, MEMORY_ERROR, RUN_ERROR, EQUIVALENT;
Stryker CompileError, RuntimeError, Ignored). Any other status raises ValueError: never guessed.

Formats:
- stryker : mutation-testing-report-schema JSON (files.<path>.mutants[]; status Killed, Survived,
            NoCoverage, Timeout). Confirmed from the schema in stryker-mutator/mutation-testing-elements.
- pit     : mutations.xml (outputFormats XML). Layout confirmed from PIT source: hcoles/pitest at commit
            1c6bfcdfdc6078313f5377b31630331e3fb56a33, XMLReportListener.java (elements) and
            DetectionStatus.java (status names). PIT gives class + basename, so Mutant.file is the
            package path, e.g. com/x/Order.java (from <mutatedClass> + <sourceFile>); the gate matches
            it against changed files by path suffix.
- mutmut, gremlins : no machine-readable per-mutant format could be confirmed in their docs (mutmut:
            only `export-cicd-stats`, format undocumented; gremlins: no documented JSON output). Their
            adapters raise ValueError "unsupported, confirm at adoption" instead of guessing a format.
"""
from __future__ import annotations

import json
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from pathlib import Path

TOOLS = ("pit", "stryker", "mutmut", "gremlins")


@dataclass(frozen=True)
class Mutant:
    file: str
    line: int
    mutator: str
    status: str  # "killed" | "survived" | "no_coverage" | "timeout"


_PIT = {"KILLED": "killed", "SURVIVED": "survived", "NO_COVERAGE": "no_coverage", "TIMED_OUT": "timeout",
        "NOT_STARTED": "no_coverage", "STARTED": "no_coverage"}
_PIT_DROP = {"NON_VIABLE", "MEMORY_ERROR", "RUN_ERROR", "EQUIVALENT"}
_STRYKER = {"Killed": "killed", "Survived": "survived", "NoCoverage": "no_coverage", "Timeout": "timeout",
            "Pending": "no_coverage"}
_STRYKER_DROP = {"CompileError", "RuntimeError", "Ignored"}


def _unsupported(tool: str) -> ValueError:
    return ValueError(f"{tool}: unsupported, confirm at adoption: no documented machine-readable "
                      f"per-mutant report format was confirmed for this tool")


def _status(tool: str, raw: str, known: dict, drop: set) -> str | None:
    """Normalized status, None for a known invalid outcome; ValueError for anything else."""
    if raw in known:
        return known[raw]
    if raw in drop:
        return None
    raise ValueError(f"{tool}: unknown mutant status '{raw}'; refusing to guess how it counts")


def _pit(path: Path) -> tuple[list[Mutant], int]:
    try:
        root = ET.parse(path).getroot()
    except ET.ParseError as e:
        raise ValueError(f"pit: not valid XML: {e}") from e
    if root.tag != "mutations":
        raise ValueError(f"pit: root element is <{root.tag}>, expected <mutations>")
    out, dropped = [], 0
    for m in root.findall("mutation"):
        status = _status("pit", m.get("status", ""), _PIT, _PIT_DROP)
        if status is None:
            dropped += 1
            continue
        cls = (m.findtext("mutatedClass") or "").split("$")[0]
        src = m.findtext("sourceFile") or ""
        line = m.findtext("lineNumber") or ""
        if not cls or not src or not line.isdigit():
            raise ValueError("pit: <mutation> without mutatedClass, sourceFile or a numeric lineNumber")
        pkg = cls.rsplit(".", 1)[0].replace(".", "/") + "/" if "." in cls else ""
        mutator = (m.findtext("mutator") or "").rsplit(".", 1)[-1]
        out.append(Mutant(pkg + src, int(line), mutator, status))
    return out, dropped


def _stryker(path: Path) -> tuple[list[Mutant], int]:
    try:
        data = json.loads(path.read_text())
    except ValueError as e:
        raise ValueError(f"stryker: not valid JSON: {e}") from e
    files = data.get("files") if isinstance(data, dict) else None
    if not isinstance(files, dict):
        raise ValueError("stryker: no top-level 'files' object (not a mutation-testing report)")
    out, dropped = [], 0
    for name, f in files.items():
        for m in f.get("mutants", []):
            status = _status("stryker", m.get("status", ""), _STRYKER, _STRYKER_DROP)
            if status is None:
                dropped += 1
                continue
            try:
                line = int(m["location"]["start"]["line"])
            except (KeyError, TypeError, ValueError) as e:
                raise ValueError(f"stryker: mutant {m.get('id')} in {name} has no location.start.line") from e
            out.append(Mutant(name.replace("\\", "/"), line, str(m.get("mutatorName", "")), status))
    return out, dropped


def parse_report(tool: str, path: Path) -> tuple[list[Mutant], int]:
    """(mutants, number dropped as invalid). ValueError: unknown or unsupported tool, bad report, unknown status."""
    if tool not in TOOLS:
        raise ValueError(f"unknown tool '{tool}', expected one of {', '.join(TOOLS)}")
    if tool in ("mutmut", "gremlins"):
        raise _unsupported(tool)
    try:
        return (_pit if tool == "pit" else _stryker)(Path(path))
    except OSError as e:
        raise ValueError(f"{tool}: cannot read report {path}: {e}") from e


def parse(tool: str, path: Path) -> list[Mutant]:
    return parse_report(tool, path)[0]
