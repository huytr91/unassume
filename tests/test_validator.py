#!/usr/bin/env python3
"""Tests for the unassume validator and Claude Code gate hook.

Stdlib only. Run from anywhere:

    python3 -m unittest discover -s <skill-dir>/tests -v
    # or directly:
    python3 <skill-dir>/tests/test_validator.py
"""

import copy
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VALIDATOR = ROOT / "scripts" / "validate_ledger.py"
HOOK = ROOT / "hooks" / "pretooluse_gate.py"
EXAMPLE = ROOT / "examples" / "brief-08-backup"
LEDGER = EXAMPLE / "ledger.json"
DRAFT = EXAMPLE / "draft.md"
PROMPT = EXAMPLE / "prompt.txt"


def run_validator(ledger, draft, sources, gate=False):
    cmd = [sys.executable, str(VALIDATOR), "--ledger", str(ledger), "--draft", str(draft)]
    for src in sources:
        cmd += ["--source", str(src)]
    if gate:
        cmd.append("--gate")
    return subprocess.run(cmd, capture_output=True, text=True)


def run_hook(payload, ledger_path):
    env = dict(os.environ, UNASSUME_LEDGER=str(ledger_path))
    return subprocess.run(
        [sys.executable, str(HOOK)],
        input=json.dumps(payload),
        capture_output=True,
        text=True,
        env=env,
    )


class TempDirCase(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = Path(self.tmp.name)

    def tearDown(self):
        self.tmp.cleanup()

    def write(self, name, text):
        path = self.dir / name
        path.write_text(text, encoding="utf-8")
        return path

    def modified_ledger(self, mutate):
        data = json.loads(LEDGER.read_text(encoding="utf-8"))
        mutate(data)
        return self.write("ledger.json", json.dumps(data, ensure_ascii=False))


class TestExample(TempDirCase):
    def test_a_example_validates(self):
        result = run_validator(LEDGER, DRAFT, [PROMPT])
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn("VALID", result.stdout)

    def test_b_example_gate_blocked(self):
        result = run_validator(LEDGER, DRAFT, [PROMPT], gate=True)
        self.assertEqual(result.returncode, 3, result.stdout + result.stderr)
        self.assertIn("GATE BLOCKED", result.stdout)
        self.assertIn("backup-time", result.stdout)


class TestValidatorErrors(TempDirCase):
    def test_c_confirmed_number_not_in_source(self):
        def mutate(data):
            for slot in data["slots"]:
                if slot["id"] == "retention-days":
                    slot.update(
                        value="45 days", source="user", status="confirmed", type="N"
                    )

        ledger = self.modified_ledger(mutate)
        result = run_validator(ledger, DRAFT, [PROMPT])
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn("SOURCE_NOT_FOUND", result.stdout)
        self.assertIn("retention-days", result.stdout)

    def test_d_unledgered_number_in_draft(self):
        draft_text = DRAFT.read_text(encoding="utf-8") + "\n- Giữ 99 bản gần nhất.\n"
        draft = self.write("draft.md", draft_text)
        result = run_validator(LEDGER, draft, [PROMPT])
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn("UNLEDGED_NUMBER", result.stdout)
        self.assertIn("99", result.stdout)

    def test_e_inferred_confirmed_rejected(self):
        def mutate(data):
            for slot in data["slots"]:
                if slot["id"] == "backup-time":
                    slot["status"] = "confirmed"  # source stays "inferred"

        ledger = self.modified_ledger(mutate)
        result = run_validator(ledger, DRAFT, [PROMPT])
        self.assertEqual(result.returncode, 2, result.stdout + result.stderr)
        self.assertIn("INFERRED_CONFIRMED", result.stdout)
        self.assertIn("backup-time", result.stdout)


class TestHook(TempDirCase):
    def bash_payload(self, command):
        return {
            "tool_name": "Bash",
            "tool_input": {"command": command},
            "cwd": str(self.dir),
        }

    def test_f_hook_denies_git_push_with_undecided_s_slots(self):
        result = run_hook(self.bash_payload("git push origin main"), LEDGER)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('"permissionDecision": "deny"', result.stdout)
        decision = json.loads(result.stdout)["hookSpecificOutput"]
        self.assertEqual(decision["permissionDecision"], "deny")
        self.assertIn("backup-time", decision["permissionDecisionReason"])

    def test_f_hook_allows_plain_ls(self):
        result = run_hook(self.bash_payload("ls -la"), LEDGER)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertNotIn("deny", result.stdout)
        self.assertEqual(result.stdout.strip(), "")

    def test_hook_denies_dangerous_command_when_ledger_missing(self):
        missing = self.dir / "no-such-ledger.json"
        result = run_hook(self.bash_payload("rm -rf build/"), missing)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertIn('"permissionDecision": "deny"', result.stdout)

    def test_hook_passes_dangerous_command_when_gate_passes(self):
        data = json.loads(LEDGER.read_text(encoding="utf-8"))
        for slot in data["slots"]:
            if slot["type"] == "S":
                slot.update(status="confirmed", source="user")
        ledger = self.write("ledger.json", json.dumps(data, ensure_ascii=False))
        result = run_hook(self.bash_payload("git push origin main"), ledger)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
        self.assertEqual(result.stdout.strip(), "")


if __name__ == "__main__":
    unittest.main(verbosity=2)
