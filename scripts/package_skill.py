#!/usr/bin/env python3
"""Create a deterministic, uploadable unassume skill ZIP."""

from __future__ import annotations

import argparse
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "dist" / "unassume-skill.zip"
RUNTIME_PATHS = (
    "SKILL.md",
    "LICENSE",
    "schema/ledger.schema.json",
    "scripts/validate_ledger.py",
    "hooks/pretooluse_gate.py",
    "hooks/claude-code-settings.example.json",
    "examples/brief-08-backup/prompt.txt",
    "examples/brief-08-backup/draft.md",
    "examples/brief-08-backup/ledger.json",
    "references/muse-soft-install.md",
    "references/ledger-workflow.md",
)


def build(output: Path) -> Path:
    missing = [relative for relative in RUNTIME_PATHS if not (ROOT / relative).is_file()]
    if missing:
        raise FileNotFoundError("missing runtime files: " + ", ".join(missing))
    output.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(output, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        for relative in sorted(RUNTIME_PATHS):
            source = ROOT / relative
            info = zipfile.ZipInfo(f"unassume/{relative}")
            info.date_time = (1980, 1, 1, 0, 0, 0)
            info.compress_type = zipfile.ZIP_DEFLATED
            info.external_attr = 0o644 << 16
            archive.writestr(info, source.read_bytes())
    return output


def main() -> int:
    sys.stdout.reconfigure(encoding="utf-8", errors="backslashreplace")
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()
    print(build(args.output.resolve()))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
