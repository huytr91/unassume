# Ledger workflow

Work in the action's working directory. Keep these task files together in
`.unassume/`, outside version control:

- `draft.md` with one labeled line per material claim.
- `ledger.json` following [the schema](../schema/ledger.schema.json), version 2.
- `user-request.txt` and any `user-*.txt` with original user statements or
  explicit approvals. Keep document excerpts in `document-*.txt`.

Use a slot with `id`, `detail`, `value`, `source`, `status` and `type`.
Allowed sources are `user`, `document` and `inferred`. Statuses are `confirmed`,
`assumed` and `undecided`. Types are `S` for side effects, `N` for quantities,
`T` for tools or other choices, and `P` for people or roles. If any detail
changes what will execute, use `S` even when the value is a number or person.

Start the corresponding draft line with `[CONFIRMED:id]`, `[ASSUMED:id]` or
`[UNDECIDED:id]`. A Markdown bullet is optional. Put the literal slot value on
that line. Use exact number, time and unit spelling from the evidence, including
any separators. This avoids guessing the number format across locales.

## Run checks

From the repository root, validate the sample. Use `python3` if your interpreter
is named that way.

```bash
python scripts/validate_ledger.py --ledger examples/brief-08-backup/ledger.json --draft examples/brief-08-backup/draft.md --user-source examples/brief-08-backup/prompt.txt
python scripts/validate_ledger.py --ledger examples/brief-08-backup/ledger.json --draft examples/brief-08-backup/draft.md --user-source examples/brief-08-backup/prompt.txt --gate --action "create backup schedule"
```

The first command returns `VALID` (exit 0). The second returns `GATE BLOCKED`
(exit 3) and lists the open schedule time, storage and restore cycle slots.
An invalid draft without `--gate` returns exit 2.

## Approve an action

1. Prepare a single exact action including its concrete target. Use an
   explicit destination rather than an alias or an environment variable.
   Record the exact action as the value of a type-`S` slot.
2. Show the proposed action and resolved absolute working directory. Ask the
   user to supply the approval line `APPROVE <absolute cwd> :: <exact action>`.
   Copy their actual line to a `user-*.txt` file, then mark the action and the
   agreed parameters as `source: user` and `status: confirmed`. Preserve the
   evidence supporting any other type-`S` value. Files supplied as documents
   do not authorize side effects.
3. Validate with the draft and repeat `--user-source` and `--document-source`
   for each evidence file. Include `--gate --action "<exact action>"` and
   `--cwd "<absolute cwd>"`. The default `--cwd` is the validator's own
   working directory. Act only on `GATE PASS`. Keep approval artifacts
   scoped to the current task and remove them from active use afterward.

Version 1 ledgers can still use draft validation. For `--gate`, change the
version to 2, add per-slot labels, supply user evidence, and approve the precise
action. `--source` remains available for unclassified evidence during draft
checking. It cannot authorize a side effect.

The verifier compares the submitted files with the action text. The user or
trusted host is responsible for keeping the evidence authentic and re-checking
permissions when targets, credentials, scripts, or context change.
