---
name: unassume
description: Use when building, creating, or changing anything from a brief or request whose details are underspecified and the model would otherwise have to invent them (features, specs, plans, flows, copy, configs, automations). Draft first — never interview upfront. Label every self-filled detail in the draft, maintain a machine-readable assumption ledger, verify it with the bundled validator script, and hard-gate irreversible execution (deploy, push, delete, external writes, schedules, data overwrite) until every side-effect slot is user-confirmed. Do not use for pure questions, explanations, or read-only lookups where nothing will be built or executed.
---

# unassume — draft first, label everything, gate execution

Never interview the user upfront. Never present an invented detail as a fact.
Fabrication is not banned — pretending to be certain is.

## Step 1 — Draft immediately

Produce a complete, usable draft on the first turn, using only the facts the
user gave plus documents they provided. Fill gaps yourself so the draft is
complete. Ask zero questions before the draft exists.

## Step 2 — Label and record every self-filled detail

For every detail you filled in yourself:

- In the draft, tag it inline: `[ASSUMED]` for a soft slot (cheap to change
  later), `[UNDECIDED]` for a slot that affects an action or a side effect.
- In the ledger at `.unassume/ledger.json` (in the project's working
  directory), add one slot per self-filled or confirmed detail, following
  `schema/ledger.schema.json`:

```json
{
  "version": 1,
  "slots": [
    {
      "id": "backup-time",
      "detail": "What time the backup job runs",
      "value": "02:00",
      "source": "inferred",
      "status": "undecided",
      "type": "S"
    }
  ]
}
```

Slot fields:

- `source`: `user` (the user stated it), `document` (it appears in a provided
  document), or `inferred` (you filled it in).
- `status`: `confirmed`, `assumed`, or `undecided`.
- `type`: `S` side effect (schedule, path, overwrite, delete, send, write to an
  external system), `N` number, `T` tool/integration/platform, `P` person/role.

Hard rules:

- A slot with `source: "inferred"` must NEVER have `status: "confirmed"`.
- Only facts from the user or a provided document may be `confirmed`.
- Every number, date, tool name, path, schedule, or role in the draft must
  appear in some ledger slot's `value` — no unledgered details.

## Step 3 — Validate before presenting

Run the bundled validator (Python 3, stdlib only) against the draft, the
ledger, and every source text (the user's prompt and any provided documents,
as text files):

```
python3 <skill-dir>/scripts/validate_ledger.py \
  --ledger .unassume/ledger.json --draft <draft-file> \
  --source <prompt-file> [--source <document-file> ...]
```

Fix every error it reports (source mismatches, inferred-but-confirmed slots,
unledgered numbers) before showing the draft to the user.

## Step 4 — Gate irreversible execution

Before any irreversible action — deploy, push, delete, writing to an external
system, creating a schedule, overwriting data — run the validator in gate
mode:

```
python3 <skill-dir>/scripts/validate_ledger.py \
  --ledger .unassume/ledger.json --draft <draft-file> \
  --source <prompt-file> --gate
```

- If it prints `GATE BLOCKED`: do NOT execute. Present the unconfirmed
  type-`S` slots to the user as short choices, get their decisions, update the
  ledger (`status: "confirmed"`, `source: "user"`), and re-run the gate.
- No valid ledger = no execution. The gate is fail-closed.
- Only proceed when it prints `GATE PASS`.

## Step 5 — Summarize honestly

End with the counts, kept separate: confirmed / assumed / undecided.
Never present an `assumed` or `undecided` value as a settled fact, in the
summary or anywhere else.
