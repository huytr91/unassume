# Installing unassume

Build the skill ZIP with a working Python 3.10 or later interpreter.

```bash
python scripts/package_skill.py
```

Use `python3` if that is the executable on your platform. The output is
`dist/unassume-skill.zip` with one top-level `unassume/` directory. Extract that
directory whole when installing into a skills folder.

| Host | Installation route |
|---|---|
| Codex | Place the folder in `.agents/skills/` for a repository, or `~/.agents/skills/` for your user. Invoke `$unassume`. |
| ChatGPT | Use a surface with skill access. For distribution through the Plugin Directory, include the skill folder in an OpenAI plugin. This ZIP contains the standalone skill. |
| Claude | In Customize → Skills, choose Upload a skill and select the ZIP. Code execution must be available to use the validator. |
| Claude Code | Place the folder in `.claude/skills/` for a project, or `~/.claude/skills/` for your user. |
| Google Antigravity | Place the folder in `.agents/skills/` for a workspace or `~/.gemini/config/skills/` globally. |
| Muse | Use the [copy/paste adaptation](references/muse-soft-install.md) for prompt guidance. |

Host guides: [OpenAI](https://learn.chatgpt.com/docs/build-skills),
[Claude](https://support.claude.com/en/articles/12512180-use-skills-in-claude),
[Claude Code skills](https://code.claude.com/docs/en/skills), and
[Antigravity](https://antigravity.google/docs/skills/).

## Optional Claude Code hook

Use a Claude Code version that supports `onFailure` (2.1.295 or later). Merge
[the sample settings](hooks/claude-code-settings.example.json) into the Claude
Code settings. Replace the `command` value with the actual absolute path to a
tested Python interpreter and the hook path in `args` with the actual absolute
script path. On Windows, use `python.exe`'s real path and escape backslashes in
JSON. The command and its arguments are separate, so paths can contain spaces.

The hook reads `.unassume/ledger.json`, `draft.md`, `user-*.txt` and optional
`document-*.txt` beside the ledger. `UNASSUME_LEDGER` can override the ledger
location. The hook applies to selected Bash and PowerShell commands, and
`onFailure: "block"` blocks a matched tool call if the hook can’t start or
fails. Keep the host's normal permission checks enabled. See
[Claude Code hooks](https://code.claude.com/docs/en/hooks#block-the-action-when-a-hook-fails).

See [the ledger workflow](references/ledger-workflow.md) for creating evidence
and testing an action. Other hosts can invoke the same validator before a
consequential action when Python is available.
