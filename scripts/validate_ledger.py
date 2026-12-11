#!/usr/bin/env python3
"""Validate an unassume ledger. Exit 0 on success, 2 on invalid draft, 3 on blocked gate."""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from pathlib import Path

SOURCES = {"user", "document", "inferred"}
STATUSES = {"confirmed", "assumed", "undecided"}
TYPES = {"S", "N", "T", "P"}
FIELDS = {"id", "detail", "value", "source", "status", "type"}
SLOT_ID = re.compile(r"[A-Za-z][A-Za-z0-9_-]*")
MARKER = re.compile(r"^\s*(?:[-*+] )?\[(CONFIRMED|ASSUMED|UNDECIDED):([^\]\s]+)\]\s*(.*)$")
# Compare lexical tokens instead of guessing the meaning of decimal/grouping separators.
NUMBER = re.compile(r"[+\-−]?(?:[0-9]+(?:[.,:/-][0-9]+)*|[.,][0-9]+)(?:[eE][+\-−]?[0-9]+)?")


def setup_output() -> None:
    for stream in (sys.stdout, sys.stderr):
        if hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="backslashreplace")


def reject_duplicate_keys(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError(f"duplicate key {key!r}")
        result[key] = value
    return result


def normalize(text: str) -> str:
    return " ".join(text.casefold().split())


def contains_value(text: str, value: str) -> bool:
    text, value = normalize(text), normalize(value)
    if NUMBER.fullmatch(value):
        return value in NUMBER.findall(text)
    start = r"(?<![\w+−-])" if value[0].isdigit() else r"(?<!\w)"
    return re.search(start + re.escape(value) + r"(?!\w)", text) is not None


def text_value(slot: dict) -> str:
    return str(slot["value"])


def load_ledger(path: Path) -> tuple[dict | None, list[str]]:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"), object_pairs_hook=reject_duplicate_keys)
    except (OSError, ValueError, RecursionError) as exc:
        return None, [f"LEDGER_INVALID: {exc}"]
    if (
        not isinstance(data, dict) or set(data) != {"version", "slots"}
        or type(data["version"]) is not int or data["version"] not in (1, 2)
        or not isinstance(data["slots"], list)
    ):
        return None, ["LEDGER_INVALID: expected version 1 or 2 and a slots array"]

    errors = []
    ids = set()
    for index, slot in enumerate(data["slots"]):
        if not isinstance(slot, dict) or set(slot) != FIELDS:
            errors.append(f"SLOT_INVALID [#{index}]: expected exactly {', '.join(sorted(FIELDS))}")
            continue
        sid = slot["id"]
        if not isinstance(sid, str) or not SLOT_ID.fullmatch(sid):
            errors.append(f"BAD_FIELD [#{index}]: invalid slot id")
            continue
        if sid in ids:
            errors.append(f"DUPLICATE_ID [{sid}]")
        ids.add(sid)
        if not isinstance(slot["detail"], str) or not slot["detail"].strip():
            errors.append(f"BAD_FIELD [{sid}]: detail must be non-empty text")
        value = slot["value"]
        if not (
            (isinstance(value, str) and value.strip())
            or type(value) is int
            or (type(value) is float and math.isfinite(value))
        ):
            errors.append(f"BAD_FIELD [{sid}]: value must be non-empty text or a finite number")
        for field, allowed in (("source", SOURCES), ("status", STATUSES), ("type", TYPES)):
            if not isinstance(slot[field], str) or slot[field] not in allowed:
                errors.append(f"BAD_ENUM [{sid}]: invalid {field}")
    return data, errors


def read_text(path: Path, role: str) -> tuple[str, list[str]]:
    try:
        return path.read_text(encoding="utf-8-sig"), []
    except (OSError, ValueError) as exc:
        return "", [f"{role}_UNREADABLE: {exc}"]


def check_draft(draft: str, slots: list[dict], sources: list[str], version: int) -> list[str]:
    allowed = set()
    for text in [*sources, *(text_value(slot) for slot in slots)]:
        allowed.update(NUMBER.findall(text))
    lines = [(line, MARKER.match(line)) for line in draft.splitlines()]
    claims = "\n".join(match[3] if match else line for line, match in lines)
    errors = [f"UNLEDGED_NUMBER: {number}" for number in sorted(set(NUMBER.findall(claims)) - allowed)]
    if version == 1:
        for status in ("assumed", "undecided"):
            if any(slot["status"] == status for slot in slots) and f"[{status.upper()}]" not in draft:
                errors.append(f"MISSING_{status.upper()}_LABEL")
        return errors

    by_id = {slot["id"]: slot for slot in slots}
    seen = set()
    for _, match in lines:
        if not match:
            continue
        status, sid, claim = match.groups()
        if sid in seen:
            errors.append(f"DUPLICATE_LABEL [{sid}]")
        seen.add(sid)
        slot = by_id.get(sid)
        if slot is None:
            errors.append(f"UNKNOWN_LABEL [{sid}]")
        elif slot["status"].upper() != status:
            errors.append(f"WRONG_LABEL_STATUS [{sid}]")
        elif not contains_value(claim, text_value(slot)):
            errors.append(f"DRAFT_VALUE_MISMATCH [{sid}]")
    errors.extend(f"MISSING_SLOT_LABEL [{sid}]" for sid in sorted(by_id.keys() - seen))
    return errors


def check_evidence(slots: list[dict], sources: dict[str, list[str]], gate: bool) -> list[str]:
    errors = []
    for slot in slots:
        if slot["status"] != "confirmed":
            continue
        sid, source = slot["id"], slot["source"]
        if source == "inferred":
            errors.append(f"INFERRED_CONFIRMED [{sid}]")
            continue
        evidence = sources[source]
        if gate and slot["type"] == "S":
            if source != "user":
                errors.append(f"USER_APPROVAL_REQUIRED [{sid}]")
                continue
        else:
            evidence = [*evidence, *sources["shared"]]
        if not any(contains_value(text, text_value(slot)) for text in evidence):
            errors.append(f"SOURCE_NOT_FOUND [{sid}]")
    return errors


def check_action(data: dict, user_sources: list[str], action: str, cwd: Path) -> list[str]:
    side_effects = [slot for slot in data["slots"] if slot["type"] == "S"]
    if not side_effects:
        return ["NO_SIDE_EFFECT_SLOT"]
    unresolved = [f"UNCONFIRMED_SIDE_EFFECT [{slot['id']}]" for slot in side_effects
                  if slot["status"] != "confirmed"]
    if unresolved:
        return unresolved
    if data["version"] != 2:
        return ["GATE_LEDGER_VERSION: use version 2 with per-slot draft labels"]
    if not action.strip() or any(char in action for char in "\r\n\0"):
        return ["GATE_ACTION_INVALID: provide one non-empty action on a single line"]
    if not cwd.is_absolute() or not cwd.is_dir():
        return ["GATE_CWD_INVALID: provide an existing absolute working directory"]
    if not any(slot["source"] == "user" and slot["value"] == action for slot in side_effects):
        return ["ACTION_NOT_IN_LEDGER"]
    try:
        resolved = cwd.resolve()
    except (OSError, RuntimeError, ValueError):
        return ["GATE_CWD_INVALID: unable to resolve the working directory"]
    approval = f"APPROVE {resolved} :: {action}"
    if not any(approval in source.splitlines() for source in user_sources):
        return ["ACTION_NOT_APPROVED: missing the exact action and directory in user evidence"]
    return []


def validate(
    ledger: Path,
    draft: Path | None,
    source_paths: dict[str, list[Path]],
    *,
    gate: bool = False,
    action: str | None = None,
    cwd: Path | None = None,
) -> list[str]:
    if gate and (draft is None or not source_paths["user"] or action is None or cwd is None):
        return ["GATE_INPUT_MISSING: --draft, --user-source, --action and cwd are required"]
    sources: dict[str, list[str]] = {"user": [], "document": [], "shared": []}
    errors = []
    for role, paths in source_paths.items():
        for path in paths:
            text, read_errors = read_text(path, "SOURCE")
            sources[role].append(text)
            errors.extend(read_errors)
    data, ledger_errors = load_ledger(ledger)
    errors.extend(ledger_errors)
    if errors or data is None:
        return errors
    slots = data["slots"]
    errors.extend(check_evidence(slots, sources, gate))
    if draft is not None:
        text, read_errors = read_text(draft, "DRAFT")
        errors.extend(read_errors or check_draft(
            text, slots, [text for group in sources.values() for text in group], data["version"]
        ))
    if gate:
        assert action is not None and cwd is not None
        errors.extend(check_action(data, sources["user"], action, cwd))
    return errors


def main() -> int:
    setup_output()
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--ledger", type=Path, required=True)
    parser.add_argument("--draft", type=Path)
    parser.add_argument("--source", type=Path, action="append", default=[], help="Unclassified source for draft verification")
    parser.add_argument("--user-source", type=Path, action="append", default=[], help="Original user request or confirmation")
    parser.add_argument("--document-source", type=Path, action="append", default=[], help="Text from a provided document")
    parser.add_argument("--gate", action="store_true")
    parser.add_argument("--action", help="Exact pending action, including its concrete target")
    parser.add_argument("--cwd", type=Path, default=Path.cwd(), help="Absolute working directory of the action")
    args = parser.parse_args()
    errors = validate(
        args.ledger, args.draft,
        {"shared": args.source, "user": args.user_source, "document": args.document_source},
        gate=args.gate, action=args.action, cwd=args.cwd,
    )
    if errors:
        print("GATE BLOCKED" if args.gate else "INVALID")
        for error in errors:
            print(f"  - {error}")
        return 3 if args.gate else 2
    print("GATE PASS" if args.gate else "VALID")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
