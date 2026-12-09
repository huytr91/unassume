# Installing unassume

This skill **needs no API key and no model of its own**: drafting uses the
host's model (ChatGPT, Claude, Cursor, Antigravity, Codex…), and verification
is a Python 3 script (stdlib only) that runs locally. The only requirement
for a folder install is `python3` on the machine.

## Compatibility

| Host | Install form | Hard gate (hook) |
|---|---|---|
| ChatGPT | Upload the zip via Plugins → Skills (plans with Skills) or a custom GPT (fallback) | No — soft layer + validator when the agent calls it |
| Claude | Claude Code: skills folder; claude.ai/desktop: Upload a skill | Sample `PreToolUse` hook for Claude Code |
| Cursor | Skills folder (`.agents/skills/`, `.cursor/skills/`…) | No hook sample — use the validator `--gate`, run by hand or called by the agent |
| Antigravity | Skills folder (`.agents/skills/` in the workspace, `~/.gemini/config/skills/` globally) | No hook sample — use the validator `--gate`, run by hand or called by the agent |
| Codex (bonus) | Skills folder `.agents/skills/`; shares the Plugin Directory with ChatGPT | No hook sample — use the validator `--gate`, run by hand or called by the agent |
| GitHub Copilot (bonus) | Skills folder `.agents/skills/` | No hook sample — use the validator `--gate`, run by hand or called by the agent |

> **Plainly, about the hard gate:** a ready-made hook currently exists only
> for **Claude Code**. Other hosts get the full skill layer (draft + labels +
> ledger) and the validator `--gate`, which the agent calls or you run by hand
> before executing — there is no hook that automatically blocks tool calls.
> Do not read the table above as "the hook works everywhere".

## Quick install with the skills CLI (all folder-based hosts)

Now that the `huytr91/unassume` repo is public in skill form:

```bash
npx skills add huytr91/unassume --skill unassume
```

For Antigravity specifically, name the target:

```bash
npx skills add huytr91/unassume -a antigravity
```

## Manual install per host

Unzipping `unassume-skill.zip` gives you the `unassume/` folder. For
folder-based hosts, drop that whole folder into the right location:

| Host | Project level | Personal level (all projects) |
|---|---|---|
| Claude Code | `.claude/skills/unassume/` | `~/.claude/skills/unassume/` |
| Codex | `.agents/skills/unassume/` | `~/.agents/skills/unassume/` (some builds use `~/.codex/skills/`) |
| Cursor | `.agents/skills/unassume/` or `.cursor/skills/unassume/` | `~/.agents/skills/unassume/` or `~/.cursor/skills/unassume/` |
| Antigravity | `<project>/.agents/skills/unassume/` (older `.agent/skills/` still supported) | `~/.gemini/config/skills/unassume/` (app/CLI/IDE all read it; older IDE builds use `~/.gemini/antigravity/skills/`) |
| GitHub Copilot | `.agents/skills/unassume/` | `~/.agents/skills/unassume/` |

`.agents/skills/` is the canonical location — Codex, Cursor, Copilot, and
Antigravity all read it; Cursor additionally reads `.claude/skills/` and
`.codex/skills/` for compatibility.

Example, for Codex/Cursor/Copilot/Antigravity at project level:

```bash
unzip unassume-skill.zip -d .agents/skills/
# -> .agents/skills/unassume/SKILL.md ...
```

For Claude Code:

```bash
unzip unassume-skill.zip -d .claude/skills/
```

How activation works after a folder install: the skill loads itself by its
`description` when a brief is underspecified (see "Everyday use" at the end).
Codex can also be invoked explicitly with `$unassume`.

### Claude (claude.ai / Claude desktop)

No folder involved: go to **Customize → Skills → Upload a skill** and upload
the skill folder's zip (`unassume-skill.zip`). The Skills feature depends on
your plan — plans without Skills can use the ChatGPT fallback below with a
custom GPT in the same way (paste `SKILL.md` into Instructions, upload the
`scripts/` files as Knowledge, enable Code Interpreter).

### ChatGPT

Skills in ChatGPT are currently available on **Business / Enterprise /
Healthcare / Edu** plans (Skills must be enabled in the workspace): go to
**Plugins → Skills → Create → Upload from your computer** and upload the
skill folder's zip. Codex shares the Plugin Directory with ChatGPT.

Plans without Skills use the **custom-GPT fallback**:

1. Create a custom GPT and paste the entire contents of `SKILL.md` into
   **Instructions**.
2. Upload the files in `scripts/` (and `schema/` if you like) into
   **Knowledge**.
3. Enable **Code Interpreter** so the GPT can run the validator in Python.

> This fallback is a **purely soft layer**: no hard gate hook, nothing that
> can block an execution action — the GPT follows the instructions as far as
> it follows them. For a real hard gate, use Claude Code (hook sample
> included) or a folder-based host plus the validator `--gate` run before
> executing.

## Registering the execution gate for Claude Code (optional but recommended)

The skill layer + validator work as soon as the skill is installed. For a
**hard** gate — a hook that blocks dangerous `Bash` tool calls (push, deploy,
`rm`, cron, publish…) while the ledger still has unconfirmed type-`S`
slots — register the hook:

1. Open `hooks/claude-code-settings.example.json` in the skill folder and
   replace `/ABSOLUTE/PATH/TO` with the real absolute path to the installed
   `unassume/` folder.
2. Merge that `hooks` snippet into the project's `.claude/settings.json`
   (or `~/.claude/settings.json` to apply it to every project).
3. The ledger is looked up by default at
   `<working directory>/.unassume/ledger.json`. If your ledger lives
   elsewhere, set the `UNASSUME_LEDGER` environment variable to point at
   that ledger file.

Hook behavior: a `Bash` command outside the execution group passes through
silently; a command in the execution group triggers a ledger check — if the
gate passes it runs, if not (including a missing or invalid ledger —
fail-closed) it returns `permissionDecision: "deny"` along with the list of
unconfirmed type-`S` slots.

Hosts other than Claude Code: no hook sample. Before an execution action, run
the validator in gate mode yourself (see the `--gate` command in the check
section below) — only proceed when it passes (exit 0).

## Check after installing

Try it on the packaged example — no real brief needed:

```bash
cd <install location>/unassume/examples/brief-08-backup
python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt
# expected: VALID

python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt --gate
# expected: GATE BLOCKED (exit 3)

cd ../..
python3 -m unittest discover -s tests
# expected: Ran 9 tests — OK
```

## Everyday use

No special command needed: when a brief is missing details the agent is
about to fill in itself (building, writing a spec/plan/flow, configs,
copy…), the skill activates by its `description`. The agent will:

1. Draft immediately, with self-filled details labeled `[ASSUMED]` /
   `[UNDECIDED]`.
2. Write the ledger to `.unassume/ledger.json` in the working directory and
   run the validator itself before presenting the draft.
3. Before an irreversible execution action, run the validator `--gate`; if
   blocked, it presents the undecided type-`S` slots for you to confirm,
   updates the ledger, and only then proceeds.
