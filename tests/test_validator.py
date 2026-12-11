import json
import os
import subprocess
import sys
import tempfile
import unittest
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
VALIDATOR = ROOT / "scripts" / "validate_ledger.py"
HOOK = ROOT / "hooks" / "pretooluse_gate.py"
EXAMPLE = ROOT / "examples" / "brief-08-backup"


def run_script(script, *args, payload=None, **env):
    return subprocess.run(
        [sys.executable, "-B", str(script), *map(str, args)],
        input=payload, capture_output=True, encoding="utf-8",
        env={**os.environ, **env}, timeout=15,
    )


def slot(value, *, sid="quantity", status="confirmed", source="user", kind="N"):
    return dict(id=sid, detail="Fixture value", value=value, type=kind, status=status, source=source)


class Case(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.cwd = Path(temp.name).resolve()
        self.files = self.cwd / ".unassume"
        self.files.mkdir()
        self.ledger = self.files / "ledger.json"
        self.draft = self.files / "draft.md"
        self.evidence = self.files / "user-request.txt"
        self.evidence.write_text("Order 1.5 kg and run at 02:00.", encoding="utf-8")
        self.draft.write_text("- [CONFIRMED:quantity] Order 1.5 kg.", encoding="utf-8")

    def write_ledger(self, *slots, version=2):
        self.ledger.write_text(json.dumps(dict(version=version, slots=slots)), encoding="utf-8")

    def validate(self, *extra, evidence=True):
        args = ["--user-source", self.evidence] if evidence else []
        return run_script(VALIDATOR, "--ledger", self.ledger, "--draft", self.draft, *args, *extra)

    def gate(self, action, *extra, evidence=True, cwd=None):
        return self.validate("--gate", "--action", action, "--cwd", cwd or self.cwd, *extra, evidence=evidence)

    def hook(self, action, *, tool="Bash", cwd=None):
        payload = dict(tool_name=tool, cwd=str(cwd or self.cwd), tool_input=dict(command=action))
        return run_script(HOOK, payload=json.dumps(payload), UNASSUME_LEDGER=str(self.ledger))

    def assert_result(self, process, code, message):
        self.assertEqual(process.returncode, code, process.stdout + process.stderr)
        self.assertIn(message, process.stdout)
        self.assertEqual(process.stderr, "")

    def assert_denied(self, process, message):
        self.assert_result(process, 0, message)
        decision = json.loads(process.stdout)["hookSpecificOutput"]
        self.assertEqual(decision["permissionDecision"], "deny")

    def record_action(self, action):
        self.write_ledger(slot(action, sid="operation", kind="S"))
        self.draft.write_text(f"- [CONFIRMED:operation] {action}\n", encoding="utf-8")
        self.evidence.write_text(f"APPROVE {self.cwd} :: {action}\n", encoding="utf-8")


class ValidatorTests(Case):
    def test_example_in_windows_legacy_encoding(self):
        args = ["--ledger", EXAMPLE / "ledger.json", "--draft", EXAMPLE / "draft.md",
                "--user-source", EXAMPLE / "prompt.txt"]
        self.assert_result(run_script(VALIDATOR, *args), 0, "VALID")
        result = run_script(VALIDATOR, *args, "--gate", "--action", "create backup schedule",
                            PYTHONIOENCODING="cp1252")
        self.assert_result(result, 3, "GATE BLOCKED")
        for sid in ["backup-time", "storage-destination", "restore-test-cycle"]:
            self.assertIn(f"UNCONFIRMED_SIDE_EFFECT [{sid}]", result.stdout)
        self.assertEqual(result.stdout.count("UNCONFIRMED_SIDE_EFFECT"), 3)

    def test_empty_ledger_blocks(self):
        self.write_ledger()
        self.draft.write_text("", encoding="utf-8")
        self.assert_result(self.gate("publish report"), 3, "NO_SIDE_EFFECT_SLOT")

    def test_gate_requires_draft_evidence_and_action(self):
        self.write_ledger()
        result = run_script(VALIDATOR, "--ledger", self.ledger, "--gate")
        self.assert_result(result, 3, "GATE_INPUT_MISSING")

    def test_long_confirmed_value_needs_evidence(self):
        value = "record " + "example " * 11
        self.write_ledger(slot(value.strip(), kind="S"))
        self.draft.write_text(f"[CONFIRMED:quantity] {value}", encoding="utf-8")
        self.assert_result(self.gate(value, evidence=False), 3, "GATE_INPUT_MISSING")
        self.assert_result(self.gate(value), 3, "SOURCE_NOT_FOUND")

    def test_confirmed_value_does_not_borrow_number_from_another_unit(self):
        self.write_ledger(slot("1.5 liters"))
        self.draft.write_text("[CONFIRMED:quantity] 1.5 liters", encoding="utf-8")
        self.assert_result(self.validate(), 2, "SOURCE_NOT_FOUND")

    def test_decimal_and_sign_are_not_removed(self):
        for incorrect in ("15 kg", "-1.5 kg", "+1.5 kg"):
            with self.subTest(incorrect=incorrect):
                self.write_ledger(slot(incorrect))
                self.draft.write_text(f"[CONFIRMED:quantity] {incorrect}", encoding="utf-8")
                self.assert_result(self.validate(), 2, "SOURCE_NOT_FOUND")

    def test_clock_is_one_token(self):
        self.write_ledger(slot("02:00", kind="S"))
        self.draft.write_text("[CONFIRMED:quantity] 02:00\nExtra values: 2 and 0.", encoding="utf-8")
        result = self.validate()
        self.assert_result(result, 2, "UNLEDGED_NUMBER: 2")
        self.assertIn("UNLEDGED_NUMBER: 0", result.stdout)

    def test_label_ids_do_not_add_numeric_claims(self):
        self.write_ledger(slot("1.5 kg", sid="quantity-999"))
        self.draft.write_text("- [CONFIRMED:quantity-999] Order 1.5 kg.", encoding="utf-8")
        self.assert_result(self.validate(), 0, "VALID")

    def test_v2_needs_each_slot_label(self):
        self.write_ledger(
            slot("suggested OneDrive", sid="destination", status="assumed", source="inferred", kind="T"),
            slot("suggested rclone", sid="tool", status="assumed", source="inferred", kind="T"),
        )
        self.draft.write_text("[ASSUMED:destination] suggested OneDrive\nsuggested rclone", encoding="utf-8")
        self.assert_result(self.validate(), 2, "MISSING_SLOT_LABEL [tool]")

    def test_documented_vendor_source_needs_matching_draft_value(self):
        self.evidence.write_text("Use the separate vendor list.", encoding="utf-8")
        self.write_ledger(slot("separate vendor list", sid="vendor", kind="T"))
        self.draft.write_text("[CONFIRMED:vendor] Use the production file.", encoding="utf-8")
        self.assert_result(self.validate(), 2, "DRAFT_VALUE_MISMATCH [vendor]")

    def test_malformed_ledger_returns_controlled_error(self):
        for raw in (b"\xff", b'{"version":2,"version":1,"slots":[]}', b'{"version":true,"slots":[]}'):
            with self.subTest(raw=raw):
                self.ledger.write_bytes(raw)
                self.assert_result(self.gate("publish report"), 3, "LEDGER_INVALID")
        for field in ("source", "status", "type"):
            with self.subTest(field=field):
                bad = slot("1.5 kg")
                bad[field] = []
                self.write_ledger(bad)
                self.assert_result(self.gate("publish report"), 3, "BAD_ENUM")

    def test_rejects_inferred_confirmation(self):
        self.write_ledger(slot("1.5 kg", source="inferred"))
        self.assert_result(self.validate(), 2, "INFERRED_CONFIRMED")

    def test_duplicate_slot_ids(self):
        self.write_ledger(slot("1.5 kg"), slot("1.5 kg"))
        self.assert_result(self.validate(), 2, "DUPLICATE_ID")

    def test_gate_matches_action_and_resolved_working_directory(self):
        approved = "publish report to team archive"
        self.record_action(approved)
        self.assert_result(self.gate(approved), 0, "GATE PASS")
        self.assert_result(self.gate("publish report to public archive"), 3, "ACTION_NOT_IN_LEDGER")
        other_cwd = self.cwd / "other"
        other_cwd.mkdir()
        self.assert_result(self.gate(approved, cwd=other_cwd), 3, "ACTION_NOT_APPROVED")

    def test_document_cannot_approve_an_action(self):
        action = "publish report to team archive"
        self.record_action(action)
        document = self.files / "document-spec.txt"
        document.write_bytes(self.evidence.read_bytes())
        self.evidence.write_text("Draft the report.", encoding="utf-8")
        self.assert_result(self.gate(action, "--document-source", document), 3, "SOURCE_NOT_FOUND")
        self.write_ledger(slot(action, sid="operation", kind="S", source="document"))
        self.assert_result(self.gate(action, "--document-source", document), 3, "USER_APPROVAL_REQUIRED")

    def test_v1_stays_readable_but_cannot_authorize_execution(self):
        action = "publish report to team archive"
        self.record_action(action)
        self.write_ledger(slot(action, sid="operation", kind="S"), version=1)
        self.assert_result(self.validate(), 0, "VALID")
        self.assert_result(self.gate(action), 3, "GATE_LEDGER_VERSION")


class HookTests(Case):
    def test_read_only_shell_payload_is_allowed(self):
        result = self.hook("ls -la")
        self.assertEqual(result.returncode, 0)
        self.assertEqual(result.stdout, "")

    def test_selected_commands_need_a_ledger(self):
        # These are input strings to the hook. No shell commands are run.
        for tool, command in (
            ("Bash", "git push origin main"),
            ("Bash", "git -C repo push origin main"),
            ("PowerShell", "Remove-Item -Recurse build"),
            ("PowerShell", "del /f output"),
        ):
            with self.subTest(command=command):
                self.assert_denied(self.hook(command, tool=tool), "LEDGER_INVALID")

    def test_hook_denies_bad_slot_and_unapproved_action(self):
        approved = "git push origin main"
        self.record_action(approved)
        self.assertEqual(self.hook(approved).stdout, "")
        self.assert_denied(self.hook("git push origin other"), "ACTION_NOT_IN_LEDGER")
        self.write_ledger(slot(approved, sid="operation", kind="S", source="inferred"))
        self.assert_denied(self.hook(approved), "INFERRED_CONFIRMED")
        self.write_ledger(slot(approved, sid="operation", kind="S", source=[]))
        self.assert_denied(self.hook(approved), "BAD_ENUM")

    def test_hook_needs_draft_and_user_approval(self):
        action = "git push origin main"
        self.record_action(action)
        self.draft.unlink()
        self.assert_denied(self.hook(action), "DRAFT_UNREADABLE")
        self.record_action(action)
        self.evidence.write_text(f"Proposal only: {action}.", encoding="utf-8")
        self.assert_denied(self.hook(action), "ACTION_NOT_APPROVED")

    def test_hook_denies_malformed_payload(self):
        self.assert_denied(run_script(HOOK, payload="{not json"), "invalid hook payload")

    def test_hook_starter_uses_explicit_interpreter_and_blocks_failure(self):
        config = json.loads((ROOT / "hooks/claude-code-settings.example.json").read_text(encoding="utf-8"))
        hook = config["hooks"]["PreToolUse"][0]
        self.assertEqual(hook["matcher"], "Bash|PowerShell")
        self.assertEqual(hook["hooks"][0]["onFailure"], "block")
        self.assertIn("args", hook["hooks"][0])


class PackageTests(Case):
    def test_zip_contains_runtime_and_no_private_files(self):
        output = self.cwd / "Đóng gói skill.zip"
        result = run_script(ROOT / "scripts" / "package_skill.py", "--output", output,
                            PYTHONIOENCODING="cp1252")
        self.assert_result(result, 0, output.name)
        with zipfile.ZipFile(output) as archive:
            names = archive.namelist()
            self.assertIsNone(archive.testzip())
        self.assertIn("unassume/SKILL.md", names)
        self.assertIn("unassume/references/ledger-workflow.md", names)
        self.assertIn("unassume/scripts/validate_ledger.py", names)
        self.assertTrue(all(name.startswith("unassume/") for name in names))
        self.assertFalse(any(part in name for name in names for part in ("/tests/", "/.unassume/", "__pycache__")))


if __name__ == "__main__":
    unittest.main()
