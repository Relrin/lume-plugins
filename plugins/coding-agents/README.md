# Coding agents

Your coding agents (Claude Code, Codex, Pi, Gemini CLI, OpenCode, Antigravity and others) in Lume,
each in a pane that shows it one of two ways:

- **Terminal.** The agent's own program, in a real terminal, exactly as it is anywhere else.
- **Chat.** The same agent's work drawn for reading: Markdown, code with its language coloured,
  changes to files as diffs, Mermaid diagrams as drawings, notebooks as their cells, each tool the
  agent used as a card, and its questions as buttons.

A **Terminal | UI** switch in the pane's header goes from one to the other, in place. Where the agent can go on with
a conversation by its id, the conversation goes with it.

The plugin ships no agent and talks to no server. It runs the programs you have installed, in the
folder you are working in; whatever an agent sends anywhere is the agent's own doing, as it is in a
terminal.

## What you need

An agent is two things to this plugin: the program you run in a terminal (`claude`, `codex`, `pi`),
and a way to talk to it without its terminal interface, the
[Agent Client Protocol](https://agentclientprotocol.com). Some agents speak it themselves; others
have a small program beside them that does.

| Agent          | In a terminal    | As a chat                                                           |
| -------------- | ---------------- | ------------------------------------------------------------------- |
| Claude Code    | `claude`         | `claude-agent-acp` (`npm install -g @agentclientprotocol/claude-agent-acp`) |
| Codex          | `codex`          | `codex-acp` (`npm install -g @agentclientprotocol/codex-acp`)       |
| Pi             | `pi`             | `pi-acp` (`npm install -g pi-acp`)                                  |
| Gemini CLI     | `gemini`         | `gemini --acp`                                                      |
| OpenCode       | `opencode`       | `opencode acp`                                                      |
| Antigravity    | `agy`            | `agy acp`                                                           |
| GitHub Copilot | `copilot`        | `copilot --acp`                                                     |
| Cursor         | `cursor-agent`   | `cursor-agent acp`                                                  |
| Goose          | `goose session`  | `goose acp`                                                         |
| Qwen Code      | `qwen`           | `qwen --acp`                                                        |

These are the commands as the plugin ships them. Agents change theirs from time to time: each can
be corrected under **Agents, Profiles and Defaults**, where the plugin also says which it found on
this machine. An agent whose chat program is missing still works as a terminal.

An agent that wants you signed in says so when a chat starts, and the chat offers the ways the
agent names. A way the agent does itself is asked of it. A way done in a terminal runs the agent's
own chat program in a Lume terminal, with the arguments and variables that way adds; the chat shows
that command first, and starts again when the program ends well. Variables that would change which
program is found, what an interpreter loads, or where traffic goes (`PATH`, `NODE_OPTIONS`, `LD_*`,
proxies, certificates) are never set this way, and a way whose arguments a Windows batch file would
read differently is not offered. An agent that names no way to sign in is signed in to in its own
terminal, once.

## Using it

- **New Agent Session** (the bot in the top bar, or the palette) starts the profile new sessions
  use, or else the default agent. **New Agent Session With…** offers every agent and profile, as a
  chat or a terminal. The **Top bar button** setting (Settings › Add-ons › Coding agents ›
  Details) takes the bot out of the top bar.
- In a chat: `Enter` sends, `Shift+Enter` breaks the line, `Shift+Tab` goes through the agent's
  modes, `Esc` stops the agent. `@` mentions a file of the workspace; `/` lists the agent's own
  commands; a picture can be pasted where the agent takes pictures. The model, the effort and how
  full the context is are shown when the agent says them. Whatever else the agent lets you set
  (switches, and lists of its own) is in the options menu beside the model, or with the model
  where the agent says it belongs there.
- When the agent asks before it changes or runs something, the question shows what it would do,
  and the number keys answer it.
- **Terminal | UI** in the header of an agent's pane, before the pane's own buttons, shows which
  form the agent is in and switches to the other. The gear beside it opens the settings. Both
  are there in a terminal and in a chat alike, and stay through every switch. The pane's menu has
  the rest under **Agent**: a new conversation, starting the agent again.
- **Sessions**, the clock between the two in a chat whose agent can list its sessions, searches
  them by title, in the chat's folder or in all, newest first, and opens one in the chat with what
  was said in it. A session that another tab has open is never opened a second time, since two
  copies of one session write over each other: one in another chat is shown from that chat, both
  tabs alike, questions and all; one in a terminal can be gone to, or followed in the chat as it
  goes on there, tool calls included. A followed session is read-only: **Take over** closes the
  terminal and goes on in the chat, and once the terminal ends **Continue here** does.
- The chat a terminal becomes goes on with that terminal's own session, and not with the newest
  in the folder. A Claude Code terminal on this machine is known to be on its session, also after
  it went to another with `/resume`, from the small file Claude Code keeps of each of its programs;
  where that session is open in another tab too, you are asked whether to go there. A terminal
  opened for a new Pi session begins it under an id the plugin chose.
- An agent's pane is called by the agent's name and shows its picture, in its header, its tab
  and the corner it is put away in.
- Agents run on this machine and in WSL. An agent in a terminal of a distribution of WSL is known
  by what its shell says it runs, and **UI** has its chat run in that distribution, in the
  terminal's folder there; back in a terminal, it runs there again. The switch is shown only where
  the program the chat talks to is in that distribution. Lume asks you once per distribution to let
  the plugin run the agents' programs there, as you open an agent there or press **Allow in** in
  the settings; until then nothing is looked for there. The settings say which distributions each
  agent was found in.
- An agent in a terminal over SSH or on a Rex server is named with that machine where other
  plugins are told of it, as "Claude Code on devbox", and stays a terminal: **UI** says it cannot
  run there, and leaves the terminal as it is. Nothing is started in a folder of this machine in
  its place.
  is carried over where the agent can list or load its sessions (chat) and resume one by id
  (terminal); otherwise the other side starts a new one and says so.

A chat's conversation is kept in the plugin's data folder, so it is there again after a restart
even with an agent that cannot give it again itself. An agent that can go on with a conversation
as it stands does so from that copy; one that can only give it again from its start does that, and
its account takes the copy's place. A conversation that went on in the agent's terminal is always
asked for again.

## Agents, profiles and jobs

The plugin's own settings view holds everything about the agents. It is opened from the palette
(**Agents, Profiles and Defaults**), from the gear in an agent's pane, and it is also shown in the
settings window, under **Add-ons › Coding agents**. Both are the same page.

- **New sessions**, in one line: the profile a new session uses or, with none, the agent; whether
  it opens in a terminal or a chat view; and what those come to. An agent found as a terminal only
  opens as a terminal whatever is chosen.
- **Agents**, grouped by how they stand: **Ready**, **Terminal only** (with the program the chat
  still needs, and its install line to copy), and those that are not installed, folded away with
  their install lines. A switch says whether an agent is offered when a session starts. The gear
  on a row opens how the agent is run: its terminal command, its chat command, what it is given to
  go on with a conversation, and the variables it is started with. A command that cannot be used
  is said under its field and not kept. Variables are stored as plain text, so they are not for
  secrets. **Add an agent** adds one of your own, which is run only after you allow its program.
- **Profiles**: a named recipe of agent, provider, model, effort, mode and instructions. A row
  opens to its editor; what is typed is kept when you press **Save**. Deleting a profile can be
  undone for a few seconds. **Run it outside** gives the command line and the table for
  config.toml.
- **Jobs**: the profile each kind of work uses: new sessions, Git review, commit messages and
  pull request descriptions. New sessions fall back to the default agent; the others are off
  until a profile is chosen for them. The chips in a profile's editor and these choices say the
  same thing.

**For you / This workspace** at the top chooses whose they are. A workspace can choose its own
profile and agent for new sessions, its own jobs, and turn agents on or off for itself, over yours;
what it leaves alone follows yours. Profiles are yours in every workspace. A workspace is known by
its folder.

### Profiles

A profile says things once, and the plugin says them again in each agent's own words: as
arguments of its terminal program, and as what is set on it in a chat.

| A profile's      | Is                                                                                   |
| ---------------- | ------------------------------------------------------------------------------------ |
| **Provider**     | Where the model is run: Anthropic, Amazon Bedrock, OpenRouter and so on. It chooses only. Keys and signing in are the agent's own, and the plugin holds none. |
| **Model**        | One the agent offers. The list is what the agent said when it last ran in a chat.    |
| **Effort**       | Low, Medium, High or Max: how long the model thinks before it acts.                  |
| **Mode**         | Ask before edits, Auto-accept edits, or Read-only.                                   |
| **Instructions** | Up to 4000 characters, given to the agent with the first message of a session.       |

**Not applied.** Agents differ in what they can be told. Where an agent has no setting for a part
of a profile, or does not offer the model just now, that part is left out: the session starts all
the same, and says which parts it left out (a note in a chat, a notice for a terminal). A terminal
is given no instructions; they go with a chat's first message.

**Read-only is the agent's promise, not a lock.** The plugin asks the agent for its read-only or
plan mode. An agent that does not ask before it acts can still act; nothing here stops a program
you run from writing to your files.

Profiles can also be written in the configuration file, one table each by name, and the jobs
beside them:

```toml
[plugins."addons.coding-agents".profiles.code-review]
agent = "claude"
provider = "anthropic"
model = "opus"
effort = "high"
mode = "read"
notes = """Review for correctness first, then style."""

[plugins."addons.coding-agents".jobs]
review = "code-review"
```

A profile of the file is shown in the view and changed in the file; where both have one of the
same name, the file's is used. The view says what is wrong with what the file holds.

### What each agent takes

| Agent          | In a terminal                    | In a chat                         |
| -------------- | -------------------------------- | --------------------------------- |
| Claude Code    | model, effort, mode; Bedrock and Vertex by provider | model, effort, mode  |
| Pi             | model (with its provider), effort | model, effort                    |
| Codex          | model, effort, read-only         | what it offers                    |
| Gemini CLI     | model, mode; Vertex by provider  | model, mode                       |
| GitHub Copilot | model, effort, ask and read-only | model                             |
| Cursor         | model, read-only                 | model, ask and read-only          |
| Qwen Code      | model, mode                      | model, effort                     |
| Antigravity    | model, auto-accept and read-only | model                             |
| OpenCode       | nothing yet                      | model (with its provider), effort |
| Goose          | nothing yet                      | model                             |

Claude Code and Pi were run here. The others are written from their makers' documentation and
were not run; anything that turns out not to be taken shows as not applied.

Two plain settings are in Lume's settings window, on the plugin's page: what agents open as when
nothing else says, and how diffs are laid out. Like any plugin's settings, a workspace's own
configuration file can set them too.

An agent's thinking is folded to one line in a chat, "Thought for 4s"; press it to read it.

## What it may do

| Permission        | For                                                                                  |
| ----------------- | ------------------------------------------------------------------------------------ |
| `process.run`     | The agents' programs listed above, and `cmd`, which runs programs installed with npm on Windows. Programs of agents you add are asked for one by one. |
| `sessions.spawn`  | Opening a terminal that runs an agent's own program.                                 |
| `layout.write`    | Opening chats, and putting a chat where a terminal was and the other way round.      |
| `workspace.read`  | Which terminals there are, what runs in each, and the workspace's folder.            |
| `fs.read`         | The names of the workspace's files, for `@`; the plugin's own folder; and the files Claude Code keeps of its programs that run (`~/.claude/sessions/*.json`, and nothing else in that folder), each naming the session it is on. |
| `fs.write`        | The plugin's own folder, where conversations are kept.                               |
| `clipboard.write` | The copy buttons.                                                                    |
| `panes.write`     | Typing into an agent's terminal for another plugin, asked about every time.          |

The plugin gives an agent neither Lume's files nor a terminal of Lume's: an agent reads, writes and
runs by itself, as its own settings and your answers allow.

A run without a pane (`lume agent run`, or the `run` service) has nobody to ask, so it answers the
agent's questions itself: it says no, unless it was started with `--allow-edits` and the profile's
mode is Auto-accept edits. Without `--allow-edits` such a profile's agent is started in its asking
mode, so that it does ask. That is the agent's promise and not a fence: a run turns down what the
agent asks about, and an agent that does not ask before it edits or runs something is not stopped.
A profile whose mode is Read-only is only as read-only as its agent makes it.

## From the command line

With Lume running, a profile can be run once from any terminal or script:

```
lume agent run --profile code-review "Review the last 3 commits"
git diff | lume agent run --profile code-review "Review this change"
lume agent list
```

| Word         | Does                                                                                  |
| ------------ | ------------------------------------------------------------------------------------- |
| `agent run`  | Starts the profile's agent in the folder you are in, gives it the prompt, and prints its answer as it comes. Thinking and tool use are not printed. |
| `agent list` | Prints the profiles and the agents, one a line, each with whether it can be used: `ready`, `terminal-only`, `missing`, `unknown` or `off`. |

`agent run` takes `--profile <name>` (without it: the profile new sessions use, or else the default
agent), `--cwd <folder>` and `--allow-edits`. The words that are no option are the prompt; what is
piped in comes after them, or is the prompt by itself. Everything after `--` is the prompt.

It exits with 0 when the agent finished, 1 when the run failed or could not start (the reason is on
the error stream), 2 when it was used wrongly, 130 when it was interrupted, and 4 when Lume is not
running. Interrupting it stops the agent's program. A profile's instructions go before the prompt.

A run is held to ten minutes and to 1 MiB of text, and three may be under way at once. An agent that
wants you to sign in fails the run with how that is done: a run cannot open a terminal by itself.

## For other plugins

The plugin tells other plugins which agent sessions are open, passes text to one when they ask,
opens a new one for them, and runs a profile without a pane. Git review uses it to send a review to
the agent that made the changes.

| Service   | Arguments                                 | Answer                                                              |
| --------- | ----------------------------------------- | ------------------------------------------------------------------- |
| `list`    | none                                      | The agents in terminals: `{ pane, program, title, cwd?, place?, agent?, session, status? }[]`. |
| `targets` | none                                      | `{ sessions, starts, jobs }`, described below.                      |
| `sessions`| none                                      | Every agent session with how it stands, described below.            |
| `send`    | `{ pane, text, permit? }`                 | `{ ticket, pane, program }`, at once: you are being asked, unless a `permit` covers the pane. |
| `permit`  | `{ panes, reason?, minutes? }`            | `{ permit, minutes }` once you said yes, `{ permit: null }` if not. |
| `permit.end` | `{ permit }`                           | Nothing: the permit is over.                                        |
| `start`   | `{ profile?, agent?, job?, cwd?, text?, form? }` | `{ ticket, pane }`, at once: the chat is opening. `{ pane }` in a terminal. |
| `starts`  | `{ cwd?, machine?, workspace? }`          | `{ starts }`: what a new session in that folder can be, described below. |
| `outcome` | `{ ticket }`                              | `{ state, message? }`: `waiting`, `sent`, `declined`, `failed`.     |
| `run`     | `{ profile?, job?, prompt, cwd?, allow? }`| `{ ticket, agent, profile? }`, at once: the run has begun.          |
| `result`  | `{ ticket, after?, cancel? }`             | `{ state, text, at, stop?, code?, kind?, message? }`.               |
| `reply`   | `{ key }`                                 | `{ state, text, at? }`: what a chat's agent said in its latest turn. |

`targets` is everything a caller can address:

- `sessions`: every open agent session, `{ id, pane, kind, agent?, label, title, cwd?, place?, busy? }`,
  where `kind` is `terminal` or `chat`. `list` stays as it was, with the terminals alone.
  `cwd` is a folder of this machine. A terminal on another machine, WSL among them, has `place` in its stead,
  `{ machine, label, folder? }`, with the machine as Lume names it and the folder there, and its
  `label` names the machine.
- `starts`: what a new session can be, `{ profile?, agent, label }`: the profiles first, then the
  agents, each only if it can be shown as a chat.
- `jobs`: the profile chosen for `review`, `commit` and `pr`, `{ profile, label }` each; a kind of
  work with no profile is left out.

`sessions` is what a list of agents draws. Each is
`{ key, pane, session?, kind, agent?, provider?, label, title, state, since, cwd?, place?, subs, touched }`:

- `key` is the chat's id, or `term:` and the Lume session for an agent in a terminal, whose
  `session` is given too.
- `state` is `wait` (a question to you is open or the program says it is blocked; or, since you
  last looked at it, its terminal rang the bell or its program failed), `work`, `done` (a turn
  ended and the agent is ready for your next message, whether you looked at it or not, until it
  works again) or `idle` (before its first turn, or its program ended). `since` is when it came
  to that state, in milliseconds since 1970.
- An agent in a terminal stands as its program tells the terminal (Lume's status report); one
  that tells nothing is `idle` unless it rings the bell.
- `subs` are the subagents a chat's agent started (Claude Code's Task, for one):
  `{ key, title, state, since, touched }`, `state` being `work` or `done`.
- `touched` lists the files the session's tools changed, its subagents' included, at most 500.
  A subagent's own `touched` holds those the agent said ran under it. A chat whose pane is out
  of sight lets go of its conversation after a while; its `subs` and `touched` stay as they
  were until it is shown again.
- `job` is the kind of work another plugin started a chat for with `start`, such as `review`.

`start` takes the profile named, else the agent named, else the profile the `job` uses, else
what new sessions use. A `job` given with an agent or a profile only says what the chat is
for. With `form: "terminal"` it opens the agent's own program in a tab instead of a chat, as the
profile says to start it, and needs no program that speaks for it; such a terminal is told no
`text`.

`starts` is for a menu of new sessions, such as the one under a workspace's "+" in the sidebar:
`{ agent, profile?, label, form, icon? }[]`, one for each form each agent turned on there can open in,
`chat` or `terminal`. `icon` is the agent's mark as SVG text, where it has one; its `currentColor`
is meant to be the text's. Only programs found on the folder's machine count, so a choice is never one
that fails for want of its program. The agent new sessions use comes first, with the profile
chosen for them. A folder over SSH or on a server has none, and an agent on a machine the plugin
may not run programs on yet is left out until it may. `reply` gives the text of a chat's latest turn by its `key`, how the chat stands, and
`at`, when the turn ended.

The `sessions` service has an event of the same name: `lume.services.onEvent("addons.coding-agents",
"sessions", …)` is told `{ revision }` whenever any of that changes, gathered over a tenth of a
second. Ask `sessions` again then. Like every event it reaches only a plugin that is running, so
ask once as you start.

`send` passes text to a session by its pane. Into a terminal it is typed, after Lume shows you the
text; into a chat it is said as if you had typed it there, after you are shown the agent's name and
the start of the text. It answers at once, because you may take longer to read the text than one
plugin may wait for another. `outcome` holds the question open for some twenty seconds and answers
`waiting` if nothing is decided by then; ask again until it says otherwise. `send` fails as
`agents.not-running` when no agent is in the pane and as `agents.busy` when a chat's agent is in the
middle of a turn.

`permit` is for a plugin that tells agents things while you are away from them, such as one that
hands one agent's work to the next. It asks you once, naming the plugin, the panes and the `reason`:
may these agents be told things without asking each time, for `minutes` (two hours unless said,
eight at most)? Your yes gives a `permit`, and `send` with it neither shows you the text nor waits:
into a terminal the text is pasted and Enter pressed after it, under a grant of Lume's
(`lume.panes.grant`) that covers those panes alone and ends with the time, with the pane or with
`permit.end`. A permit changes nothing else about the agent: its own questions and permission
prompts are still yours to answer. With a permit, `send` fails as `agents.busy` while the agent is at
work and as `agents.blocked` while it waits for your answer, so that nothing is typed into a
question; send again when `sessions` says it is `done` or `idle`. A pane the permit does not cover
fails as `denied`.

`start` opens a chat in a tab of its own, in `cwd` or else the workspace's folder, with the profile
that is named, or else the profile of the `job`, or else the `agent`, or else what new sessions use.
Without `text` the chat opens ready with nothing said, and `outcome` answers `sent` at once.
The text is said in it as soon as the agent is ready, and `outcome` then answers `sent`; it answers
`failed` with the reason where the agent could not be started, wants you to sign in, or was not
ready within two minutes. An agent that has only a terminal cannot be started this way.

`start` and `run` take a `machine` (and its `label`) where the folder is one of another machine.
In a distribution of WSL the agent runs there, in that folder. Over SSH or on a Rex server they
fail as `agents.elsewhere`, with `{ machine, label }`, and start nothing. Without a folder, a
workspace whose terminals start in a distribution has its agents run there, in its folder.

`run` starts a run without a pane, and `result` gives its text since `after` (a place in the text,
0 at first) with the place to ask from next as `at`. `result` is held open for some twenty seconds
when there is no new text; `state` is `running` until the last piece was given, then `done`,
`failed` or `cancelled`. With `cancel` the run is stopped. `stop` is why the agent stopped
(`end_turn`, `max_tokens`, `refusal`, and so on, or `output_limit` and `time_limit` where the run
was held to its limits), `code` what the agent's program ended with where it ended by itself, and
`kind` the plugin's kind of failure, as `agents.sign-in`. `allow` is `deny` (the default) or
`profile`, as told above. A run that ended is kept for two minutes. `run` fails as
`agents.no-profile` for a profile that is not there, `agents.job-off` for a kind of work with no
profile, and `agents.busy` when three runs are under way.

A plugin that uses them lists this one under `[dependencies]` and asks for
`"services.use" = ["addons.coding-agents"]`. Any plugin you grant that can start a session or a run
with your agents, on your accounts.

## Trying it without an agent

`test/fixtures/stand-in-agent.mjs` is a stand-in that speaks the protocol and plays a scripted turn
with everything a chat draws. Add it as an agent of your own: in a terminal `node` with the
arguments `<path>/stand-in-agent.mjs --tui`, as a chat `node <path>/stand-in-agent.mjs`, and
`--resume {session}` to go on with a conversation. With `--auth-pick` after the chat command it
wants you signed in first and names three ways to; `node <path>/stand-in-agent.mjs --logout` signs
out again. A message with the word `subagents` in it plays a turn in which it starts two
subagents, each of which changes a file.

## Not here yet

- Only one side of an agent is live at a time: a chat and the agent's terminal do not show the
  same conversation at once.
- Files dragged from the system onto a chat are not taken; mention a file with `@`.
- An agent's own terminal commands and file reads are the agent's: the chat shows what the agent
  reports of them.
