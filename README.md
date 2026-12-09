# unassume — an anti-fabrication skill for coding agents

**Draft first, label every self-filled detail, enforce a code gate at the execution step.**

`unassume` is an Agent Skill (open `SKILL.md` format) that plugs into Claude
Code, Codex, Cursor, Copilot, and more. When an agent receives a brief that
is missing details it would otherwise have to invent, the skill makes it
follow the branch-C workflow:

1. **Draft immediately, in the first turn** — no interviewing the user first.
2. **Every self-filled detail is labeled in the draft** — `[ASSUMED]` for soft
   slots, `[UNDECIDED]` for slots that affect actions or side effects — and
   recorded in a machine-readable ledger, `.unassume/ledger.json` (each slot
   carries a `source`, a `status`, and a `type`; an `inferred` slot can never
   be `confirmed`).
3. **The gate sits at execution, not at generation** — before any irreversible
   action (deploy, push, delete, writing to an external system, scheduling,
   overwriting data), the validator checks the ledger: any type-`S` slot the
   user has not confirmed blocks the action. No valid ledger means no
   execution (fail-closed).

## Two layers

| Layer | Components | Nature |
|---|---|---|
| Soft (words) | `SKILL.md` | Structured prompt the host model reads and follows: draft first, label, record the ledger, summarize with confirmed / assumed / undecided kept separate |
| Hard (code) | `scripts/validate_ledger.py` + `hooks/pretooluse_gate.py` | Plain Python (stdlib, no AI, no API): cross-checks ledger values against the original prompt/documents, flags numbers in the draft that appear in neither, and blocks execution tool calls while the gate has not passed |

The skill **needs no API key and no model of its own** — drafting uses the
host's model, verification is ordinary code running locally with `python3`.

## Compatibility

| Host | Install | How it activates |
|---|---|---|
| ChatGPT | Plugins → Skills → Create → Upload from your computer (Business/Enterprise/Healthcare/Edu plans, Skills enabled in the workspace); plans without Skills use the custom-GPT fallback | The skill loads itself by context in the workspace; in the custom GPT, open that GPT and paste the brief |
| Claude | Claude Code: drop the folder into `.claude/skills/` (project) or `~/.claude/skills/` (global); claude.ai/desktop: Customize → Skills → Upload a skill | Activates by its `description` when a brief is underspecified |
| Cursor | Drop the folder into `.agents/skills/` or `.cursor/skills/` (project), `~/.agents/skills/` or `~/.cursor/skills/` (global); Cursor also reads `.claude/skills/` and `.codex/skills/` | Activates by its `description` when a brief is underspecified |
| Antigravity | Drop the folder into `<project>/.agents/skills/` (workspace) or `~/.gemini/config/skills/` (global), or `npx skills add huytr91/unassume -a antigravity` | Activates by its `description` when a brief is underspecified |
| Codex (bonus) | `.agents/skills/` (project) or `~/.agents/skills/` (global); shares the Plugin Directory with ChatGPT | Invoke explicitly with `$unassume`, or activates by its `description` |
| GitHub Copilot (bonus) | `.agents/skills/` (project) or `~/.agents/skills/` (global) | Activates by its `description` when a brief is underspecified |

One-line install for folder-based hosts: `npx skills add huytr91/unassume --skill unassume`.
Per-host details in [INSTALL.md](INSTALL.md). Note: the hard hook gate
currently ships a sample for Claude Code only — other hosts use the validator
`--gate`, invoked by the agent or run by hand before execution.

## What makes it different

Skills like `assumption-check` or GitHub Spec Kit's `/speckit-clarify` are
all "stop and ask first": list the assumptions, then make the user confirm
*all* of them before anything is written. `unassume` differs in two ways:

1. **No upfront interview.** A complete draft arrives in the first turn;
   undecided points are collected at the action gate, where the user confirms
   them with short choices when they want to execute — no interview form to
   fill in before seeing anything.
2. **The gate is code at the execution step.** Not a promise inside a prompt:
   the validator cross-checks the source of every number (a value marked
   `confirmed` that appears in neither the prompt nor the source documents
   gets flagged), and the `PreToolUse` hook genuinely blocks dangerous tool
   calls while a type-`S` slot is still unconfirmed.

## Measured evidence (simulation)

The same 10 vague briefs from real work (vendor approval flow, MISA invoice
entry, BCTC extraction, system backup…), measured across three mechanisms:

| Measure | A: ChatGPT + soft instruction | B: hard gate à la Userward (ask first, block generation) | C: unassume (draft + labels + execution gate) |
|---|---|---|---|
| Unlabeled fabrications (invented requirements, no label) | 35 (S8 + N13 + T8 + P6) | 0 | 0 |
| Fabrications reaching execution | 35 | 0 | 0 |
| Briefs with a usable draft immediately | 10/10 (all containing fabrications) | 0/10 | 10/10 |
| Upfront questions per brief (avg) | 2.0 | 5.9 | 0 |
| Assumptions labeled | 11 items | — | 52 items |

> **Read the scope correctly:** these are results from a **same-model
> simulation, self-scored by the agent that generated the outputs** — not
> real ChatGPT or app sessions, and branch C did not yet exist as a product
> when it was measured (this package is now that product). Full numbers:
> `~/workspace/userward-ab-test/RESULTS_FULL.md` (branches A/B) and
> `RESULTS_ARM_C.md` (branch C) in the author's workspace.

## Demo: example brief 8 (FlowForge backup)

`examples/brief-08-backup/` ships `prompt.txt`, `draft.md`, and
`ledger.json` in the exact format the skill uses:

```bash
cd examples/brief-08-backup
python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt
# -> VALID            (exit 0)

python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt --gate
# -> GATE BLOCKED ... (exit 3) — remaining [UNDECIDED] type-S slots:
#    backup time 02:00, storage destination OneDrive, restore-test cycle
```

## Tests

```bash
python3 -m unittest discover -s tests -v
# Ran 9 tests — OK
```

Nine cases cover: the example validates as `VALID` (exit 0); the example
with `--gate` is `BLOCKED` (exit 3); a `confirmed` number absent from the
source → `SOURCE_NOT_FOUND` (exit 2); a number in the draft present in
neither the ledger nor the source → `UNLEDGED_NUMBER` (exit 2); an
`inferred` slot marked `confirmed` → `INFERRED_CONFIRMED`; the hook denies
`git push` while type-`S` slots are unconfirmed, allows `ls`, denies when
the ledger is missing (fail-closed), and allows when the gate has passed.

## Install

See [INSTALL.md](INSTALL.md) — paths per host (`.agents/skills/`,
`.claude/skills/`), and how to register the gate hook for Claude Code.

## Honest limitations

- The validator catches **discrete fabrications** well: numbers, dates, tool
  names, paths, schedules, roles — things that can be cross-checked against
  the prompt or documents. **Soft semantic fabrication** inside prose, not
  anchored to any slot, is much harder for ordinary code to catch.
- **Labeling is still model discipline** at the draft layer: one missed label
  turns that spot into an unlabeled fabrication in the draft. The genuinely
  hard layer sits at execution — a wrong draft is cheap to fix, a wrong
  execution is expensive, and the gate only guards the expensive door.
- 52 labels / 10 briefs in the measurement shows the risk of **label
  fatigue**: safety at the draft layer depends on the user actually reading
  the labels before treating the draft as final.
- The hook gate currently ships for Claude Code (matcher `Bash` + regex over
  the execution command group). Other hosts get the skill layer plus the
  validator run by hand; an equivalent hook has to be written per host
  mechanism.
