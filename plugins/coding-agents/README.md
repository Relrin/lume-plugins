# Coding agents

Knows which of Lume's terminals run a coding agent (Claude Code, Codex, Gemini CLI, OpenCode,
Aider and others), and types text into one when another plugin asks. Git review uses it to send a
review to the agent that made the changes.

It shows nothing of its own.

- **You are asked every time.** Before anything is typed into a terminal, Lume shows you the text,
  word for word, and types it only if you agree.
- **Only into agents.** Text is sent only to a pane that runs one of the programs listed under
  **Agent programs** in the plugin's settings, never into a shell.

## Services

| Service   | Arguments        | Answer                                                          |
| --------- | ---------------- | --------------------------------------------------------------- |
| `list`    | none             | The agents: `{ pane, program, title, cwd? }[]`.                 |
| `send`    | `{ pane, text }` | `{ ticket, pane, program }`, at once: you are being asked.      |
| `outcome` | `{ ticket }`     | `{ state, message? }`: `waiting`, `sent`, `declined`, `failed`. |

`send` answers at once, because you may take longer to read the text than one plugin may wait for
another. `outcome` holds the question open for some twenty seconds and answers `waiting` if you
have not decided by then; ask again until it says otherwise.

`send` fails as `agents.not-running` when no agent runs in the pane.

A plugin that uses them lists this one under `[dependencies]` and asks for
`"services.use" = ["addons.coding-agents"]`.
