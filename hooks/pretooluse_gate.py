#!/usr/bin/env python3
"""unassume PreToolUse gate hook for Claude Code — Python stdlib only.

Reads the hook payload (JSON) from stdin. Only Bash tool calls are examined.
When the command looks like an execution / dangerous action (push, deploy,
delete, schedule, publish, infrastructure apply, ...), the unassume ledger is
checked with the same gate logic as scripts/validate_ledger.py --gate:

  * ledger path: $UNASSUME_LEDGER, else <cwd from payload>/.unassume/ledger.json
  * BLOCKED when the ledger is missing/invalid (fail-closed) or any type-S
    slot is not confirmed -> prints a PreToolUse deny decision on stdout.

Anything else exits 0 silently. A stdin parse failure also exits 0 (the
command is then unknown, so there is nothing to gate) — but a dangerous
command with an unreadable ledger is denied.
"""

import json
import os
import re
import sys
from pathlib import Path

DANGEROUS_RE = re.compile(
    r"(git\s+push"
    r"|deploy"
    r"|\brm\s"
    r"|\brmdir\b"
    r"|drop\s+table"
    r"|truncate"
    r"|cron"
    r"|systemctl"
    r"|docker\s+compose\s+up"
    r"|npm\s+publish"
    r"|wrangler\s+deploy"
    r"|vercel"
    r"|netlify\s+deploy"
    r"|kubectl"
    r"|terraform\s+apply)",
    re.IGNORECASE,
)

STATUSES = {"confirmed", "assumed", "undecided"}
TYPES = {"S", "N", "T", "P"}
REQUIRED_SLOT_FIELDS = {"id", "detail", "value", "source", "status", "type"}


def deny(reason: str) -> int:
    print(
        json.dumps(
            {
                "hookSpecificOutput": {
                    "hookEventName": "PreToolUse",
                    "permissionDecision": "deny",
                    "permissionDecisionReason": reason,
                }
            }
        )
    )
    return 0


def check_gate(ledger_path: Path):
    """Return (blocked: bool, reason: str). Minimal validity + S-slot gate."""
    try:
        data = json.loads(ledger_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        return True, (
            f"unassume gate: ledger at {ledger_path} is missing or unreadable "
            f"({exc}). Fail-closed: execution is blocked until a valid ledger exists."
        )
    if not isinstance(data, dict) or data.get("version") != 1 or not isinstance(
        data.get("slots"), list
    ):
        return True, (
            f"unassume gate: ledger at {ledger_path} is not a valid unassume "
            "ledger (needs version=1 and a slots array). Fail-closed: execution blocked."
        )
    for slot in data["slots"]:
        if (
            not isinstance(slot, dict)
            or not REQUIRED_SLOT_FIELDS <= set(slot)
            or slot.get("status") not in STATUSES
            or slot.get("type") not in TYPES
        ):
            return True, (
                f"unassume gate: ledger at {ledger_path} contains an invalid slot "
                f"({slot!r}). Fail-closed: execution blocked."
            )
    blockers = [
        s for s in data["slots"] if s["type"] == "S" and s["status"] != "confirmed"
    ]
    if blockers:
        listing = "; ".join(
            f"[{s['id']}] {s['detail']} = {s['value']!r} (status={s['status']})"
            for s in blockers
        )
        return True, (
            "unassume gate: unconfirmed side-effect (type S) slots must be "
            f"decided by the user before this action runs: {listing}"
        )
    return False, ""


def main() -> int:
    try:
        payload = json.loads(sys.stdin.read())
    except (json.JSONDecodeError, ValueError):
        return 0  # Unknown payload: nothing identifiable to gate.
    if not isinstance(payload, dict):
        return 0
    if payload.get("tool_name") != "Bash":
        return 0
    tool_input = payload.get("tool_input") or {}
    command = tool_input.get("command", "")
    if not isinstance(command, str) or not DANGEROUS_RE.search(command):
        return 0

    env_path = os.environ.get("UNASSUME_LEDGER")
    if env_path:
        ledger_path = Path(env_path)
    else:
        cwd = payload.get("cwd") or os.getcwd()
        ledger_path = Path(cwd) / ".unassume" / "ledger.json"

    blocked, reason = check_gate(ledger_path)
    if blocked:
        return deny(reason)
    return 0


if __name__ == "__main__":
    sys.exit(main())
