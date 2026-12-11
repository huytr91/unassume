#!/usr/bin/env python3
"""Claude Code PreToolUse guard for selected Bash and PowerShell commands.

Matched calls use the same draft, evidence and action checks as the CLI.
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "scripts"))

from validate_ledger import validate  # noqa: E402

DANGEROUS_RE = re.compile(
    r"(\bgit\b[^\r\n;&|]{0,200}\b(push|clean\s+-[^\s]*f|reset\s+--hard)\b"
    r"|\b(rm|rmdir|del|erase|rd)\b"
    r"|\bremove-item\b"
    r"|\b(drop\s+table|truncate\s+table)\b"
    r"|\b(cron|crontab|schtasks)\b"
    r"|\b(npm|pnpm|yarn|python\s+-m\s+twine)\b[^\r\n;&|]{0,100}\bpublish\b"
    r"|\b(wrangler|vercel|netlify)\b[^\r\n;&|]{0,100}\bdeploy\b"
    r"|\bterraform\b[^\r\n;&|]{0,100}\b(apply|destroy)\b"
    r"|\bkubectl\b[^\r\n;&|]{0,100}\b(apply|delete|patch|replace)\b"
    r"|\bhelm\b[^\r\n;&|]{0,100}\b(install|upgrade|uninstall)\b"
    r"|\bsystemctl\b[^\r\n;&|]{0,100}\b(enable|disable|restart|start|stop)\b"
    r"|\bdeploy\b)",
    re.IGNORECASE,
)


def deny(reason: str) -> int:
    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": reason,
                }
            },
            ensure_ascii=True,
        )
    )
    return 0


def main() -> int:
    try:
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
    except (OSError, ValueError, RecursionError):
        return deny("unassume gate: invalid hook payload")
    if not isinstance(payload, dict):
        return deny("unassume gate: hook payload must be an object; fail-closed")
    tool_name = payload.get("tool_name")
    if not isinstance(tool_name, str) or not tool_name:
        return deny("unassume gate: hook payload has no tool name")
    if tool_name not in ("Bash", "PowerShell"):
        return 0
    tool_input = payload.get("tool_input")
    if not isinstance(tool_input, dict) or not isinstance(tool_input.get("command"), str):
        return deny("unassume gate: shell command is missing or invalid")
    command = tool_input["command"]
    if not DANGEROUS_RE.search(command):
        return 0

    raw_cwd = payload.get("cwd")
    if not isinstance(raw_cwd, str) or not Path(raw_cwd).is_absolute():
        return deny("unassume gate: hook payload has no absolute working directory")
    cwd = Path(raw_cwd)
    ledger_path = cwd / os.environ.get("UNASSUME_LEDGER", ".unassume/ledger.json")
    folder = ledger_path.parent
    try:
        errors = validate(
            ledger_path, folder / "draft.md",
            {"user": sorted(folder.glob("user-*.txt")),
             "document": sorted(folder.glob("document-*.txt")), "shared": []},
            gate=True, action=command, cwd=cwd,
        )
    except (OSError, ValueError, RuntimeError):
        return deny("unassume gate: unable to validate the action context")
    return deny("unassume gate: " + "; ".join(errors)) if errors else 0


if __name__ == "__main__":
    raise SystemExit(main())
