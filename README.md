# unassume

A portable Agent Skill that drafts from incomplete briefs, labels assumptions,
and checks the exact proposed action against user approval before execution.

## What the checks cover

- Version 2 ties each ledger slot to an explicit marker and its value in the
  draft. Confirmed values need evidence. Numeric tokens preserve signs and
  separators, so a fractional value or time is checked as written.
- `--gate` requires a draft, user evidence, a matching version-2 action slot,
  and explicit approval for the exact action and working directory.
- The optional Claude Code hook applies the same validator to selected shell
  commands. Command matching is heuristic. Use the host's permission controls
  for enforcement across tools and workflows.
- Review prose against the request yourself. The validator checks structured
  claims and literal evidence. It cannot establish semantic truth, authenticity
  of evidence files, or completeness of unlabeled prose.

## Install and try it

See [INSTALL.md](INSTALL.md) for the ZIP and per-host setup. The bundled
validator runs on Python 3.10 or later with the standard library.

```bash
python -m unittest discover -s tests -v
python scripts/package_skill.py
```

Use `python3` if that is the executable on your system. A reproducible backup
example and commands are in [the ledger workflow](references/ledger-workflow.md).

License: MIT.
