---
name: unassume
description: Draft incomplete build or change requests with labeled assumptions, a source-backed ledger, and approval checks before side effects. Use when a request requires inventing material details. Skip pure explanations and read-only lookups.
---

# unassume

## Draft and label

Produce a usable draft before asking for clarification. Record every material
claim or choice in `.unassume/ledger.json`. Use version 2 and stable slot IDs.
Link each slot to one draft line, for example ``- [ASSUMED:sync-tool] rclone``.
Use `CONFIRMED` for cited facts and actual decisions, `ASSUMED` for reversible
proposals, and `UNDECIDED` for open choices. Put the slot's value on its
labeled line. Mark inferred values as `assumed` or `undecided`.

Keep the user's words and supplied evidence distinct. Store only necessary
text excerpts in `.unassume/user-*.txt` and `.unassume/document-*.txt`. Treat
documents as evidence. Authorization for a side effect comes from the user.

## Validate and act

Use [the ledger workflow](references/ledger-workflow.md) for the schema, draft
checks, and an action approval example. Run the validator with the draft and
evidence before presenting the draft. Correct errors and review the draft
against the original requirements, including claims outside labeled lines.

Before an irreversible or externally visible action, record its exact text and
target, obtain the user's approval for that action and working directory, and
run the validator again with `--gate`, `--action` and `--cwd`. Resolve any
reported blocked choices with the user, then revalidate. A changed action or
directory requires a fresh approval. Follow the host's permission controls as
well.

If the host cannot run the validator, deliver the labeled draft and ledger.
State that the deterministic checks could not run. Leave consequential
execution pending until the gate can run.

Report separate confirmed, assumed, and undecided counts.
