#!/usr/bin/env python3
"""unassume ledger validator — Python stdlib only. No dependencies, no AI/API calls.

Checks a draft + assumption ledger against the original source texts:

  * ledger structure (required fields, enums, no unknown fields)
  * INFERRED_CONFIRMED  - a slot the model filled in claims to be confirmed
  * SOURCE_NOT_FOUND    - a confirmed user/document slot whose numbers (or short
                          string value) do not appear in the source texts
  * UNLEDGED_NUMBER     - a number in the draft that appears in no ledger slot
                          value and in no source text
  * --gate              - fail-closed execution gate: any type-S slot that is
                          not confirmed blocks execution

Numbers are normalised before comparison: thousand separators (. and ,,
Vietnamese and English style) and spaces are removed, leading zeros are
stripped, so 64.767.563.944, 64,767,563,944 and 64767563944 are the same
number, and 02:00 contributes the numbers 2 and 0.

Exit codes: 0 = VALID / GATE PASS, 2 = validation errors, 3 = GATE BLOCKED.
"""

import argparse
import json
import re
import sys
from pathlib import Path

SOURCES = {"user", "document", "inferred"}
STATUSES = {"confirmed", "assumed", "undecided"}
TYPES = {"S", "N", "T", "P"}
REQUIRED_SLOT_FIELDS = {"id", "detail", "value", "source", "status", "type"}
SHORT_STRING_LIMIT = 80

NUM_RE = re.compile(r"\d[\d.,]*\d|\d")


def canon_number(token: str) -> str:
    digits = re.sub(r"[.,\s]", "", token).lstrip("0")
    return digits or "0"


def extract_numbers(text: str) -> list:
    return [canon_number(m.group(0)) for m in NUM_RE.finditer(text)]


def normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", text.lower()).strip()


def load_ledger(path: str):
    """Return (data, errors). data is None when the file cannot be read/parsed."""
    try:
        raw = Path(path).read_text(encoding="utf-8")
    except OSError as exc:
        return None, [f"LEDGER_UNREADABLE: cannot read ledger '{path}': {exc}"]
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        return None, [f"LEDGER_INVALID_JSON: {exc}"]
    if not isinstance(data, dict):
        return None, ["LEDGER_INVALID: top level must be a JSON object"]

    errors = []
    if set(data) - {"version", "slots"}:
        errors.append(
            f"LEDGER_INVALID: unknown top-level fields {sorted(set(data) - {'version', 'slots'})}"
        )
    if data.get("version") != 1:
        errors.append("LEDGER_INVALID: 'version' must be 1")
    slots = data.get("slots")
    if not isinstance(slots, list):
        errors.append("LEDGER_INVALID: 'slots' must be an array")
        return data, errors

    for i, slot in enumerate(slots):
        sid = slot.get("id") if isinstance(slot, dict) else None
        label = sid if isinstance(sid, str) and sid else f"#{i}"
        if not isinstance(slot, dict):
            errors.append(f"SLOT_INVALID [{label}]: slot must be an object")
            continue
        missing = REQUIRED_SLOT_FIELDS - set(slot)
        extra = set(slot) - REQUIRED_SLOT_FIELDS
        if missing:
            errors.append(f"MISSING_FIELD [{label}]: missing {sorted(missing)}")
        if extra:
            errors.append(f"UNKNOWN_FIELD [{label}]: unknown {sorted(extra)}")
        if not isinstance(slot.get("id"), str) or not slot.get("id"):
            errors.append(f"BAD_FIELD [{label}]: 'id' must be a non-empty string")
        if not isinstance(slot.get("detail"), str) or not slot.get("detail"):
            errors.append(f"BAD_FIELD [{label}]: 'detail' must be a non-empty string")
        value = slot.get("value")
        if isinstance(value, bool) or not isinstance(value, (str, int, float)):
            errors.append(f"BAD_FIELD [{label}]: 'value' must be a string or a number")
        if slot.get("source") not in SOURCES:
            errors.append(
                f"BAD_ENUM [{label}]: source={slot.get('source')!r} not in {sorted(SOURCES)}"
            )
        if slot.get("status") not in STATUSES:
            errors.append(
                f"BAD_ENUM [{label}]: status={slot.get('status')!r} not in {sorted(STATUSES)}"
            )
        if slot.get("type") not in TYPES:
            errors.append(
                f"BAD_ENUM [{label}]: type={slot.get('type')!r} not in {sorted(TYPES)}"
            )
    return data, errors


def semantic_errors(slots, source_text: str, source_numbers: set) -> list:
    errors = []
    norm_source = normalize_text(source_text)
    for slot in slots:
        sid = slot.get("id", "?")
        source = slot.get("source")
        status = slot.get("status")
        value = slot.get("value")
        value_text = value if isinstance(value, str) else json.dumps(value)

        if source == "inferred" and status == "confirmed":
            errors.append(
                f"INFERRED_CONFIRMED [{sid}]: source=inferred can never be status=confirmed"
            )
            continue

        if source in ("user", "document") and status == "confirmed":
            numbers = extract_numbers(value_text)
            if numbers:
                for num in numbers:
                    if num not in source_numbers:
                        errors.append(
                            f"SOURCE_NOT_FOUND [{sid}]: number {num} from value "
                            f"{value_text!r} not found in any --source text"
                        )
            elif len(value_text.strip()) <= SHORT_STRING_LIMIT:
                if normalize_text(value_text) not in norm_source:
                    errors.append(
                        f"SOURCE_NOT_FOUND [{sid}]: value {value_text!r} not found "
                        "in any --source text"
                    )
    return errors


def draft_coverage_errors(draft_text: str, slots, source_numbers: set) -> list:
    allowed = set(source_numbers)
    for slot in slots:
        value = slot.get("value")
        value_text = value if isinstance(value, str) else json.dumps(value)
        allowed.update(extract_numbers(value_text))
    errors = []
    seen = set()
    for num in extract_numbers(draft_text):
        if num not in allowed and num not in seen:
            seen.add(num)
            errors.append(
                f"UNLEDGED_NUMBER: number {num} appears in the draft but in no "
                "ledger slot value and no --source text"
            )
    return errors


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(
        description="Validate an unassume assumption ledger against a draft and its sources."
    )
    parser.add_argument("--ledger", required=True, help="Path to ledger.json")
    parser.add_argument("--draft", help="Path to the draft file (draft coverage check)")
    parser.add_argument(
        "--source",
        action="append",
        default=[],
        help="Path to a source text file (the user prompt, a provided document). Repeatable.",
    )
    parser.add_argument(
        "--gate",
        action="store_true",
        help="Execution gate mode: block (exit 3) unless every type-S slot is confirmed.",
    )
    args = parser.parse_args(argv)

    def blocked(errors):
        print("GATE BLOCKED")
        for err in errors:
            print(f"  - {err}")
        return 3

    # --- read sources -------------------------------------------------------
    source_texts = []
    source_errors = []
    for src in args.source:
        try:
            source_texts.append(Path(src).read_text(encoding="utf-8"))
        except OSError as exc:
            source_errors.append(f"SOURCE_UNREADABLE: cannot read --source '{src}': {exc}")
    source_text = "\n".join(source_texts)
    source_numbers = set(extract_numbers(source_text))

    # --- read ledger --------------------------------------------------------
    data, ledger_errors = load_ledger(args.ledger)
    if args.gate and (data is None or ledger_errors):
        # Fail-closed: a missing or invalid ledger blocks execution.
        return blocked(ledger_errors or ["LEDGER_INVALID: unreadable ledger"])
    if source_errors:
        if args.gate:
            return blocked(source_errors)
        for err in source_errors:
            print(f"ERROR {err}")
        return 2
    if ledger_errors:
        for err in ledger_errors:
            print(f"ERROR {err}")
        return 2

    slots = data["slots"]
    errors = semantic_errors(slots, source_text, source_numbers)

    if args.draft:
        try:
            draft_text = Path(args.draft).read_text(encoding="utf-8")
        except OSError as exc:
            msg = f"DRAFT_UNREADABLE: cannot read --draft '{args.draft}': {exc}"
            if args.gate:
                return blocked([msg])
            print(f"ERROR {msg}")
            return 2
        errors += draft_coverage_errors(draft_text, slots, source_numbers)

    if args.gate:
        if errors:
            return blocked(errors)
        unconfirmed = [
            s for s in slots if s.get("type") == "S" and s.get("status") != "confirmed"
        ]
        if unconfirmed:
            lines = ["GATE BLOCKED — unconfirmed side-effect (type S) slots:"]
            for s in unconfirmed:
                lines.append(
                    f"  - [{s.get('id')}] {s.get('detail')} = {s.get('value')!r} "
                    f"(status={s.get('status')})"
                )
            print("\n".join(lines))
            return 3
        print("GATE PASS")
        return 0

    if errors:
        for err in errors:
            print(f"ERROR {err}")
        return 2
    print("VALID")
    return 0


if __name__ == "__main__":
    sys.exit(main())
