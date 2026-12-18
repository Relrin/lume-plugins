# Pipelines

Coding agents that work one after another, or side by side, each handing the next a note of what it
did. The agents can be on different machines: one in WSL on the backend, one on this PC on the game
client, one over SSH. Everything happens inside one Lume window, between the panes it already has.

It needs the [Coding agents](../coding-agents) plugin, which knows the agents and talks to them.

## What it does

- **Hand off to…**, in a pane's menu and in the panel. Pick the agent whose work is handed on and the
  agent that gets it. The first goes on with what it is doing. When it is ready it is asked for a
  handoff note; the second then starts from that note.
- **Pipelines.** A named list of steps, each with its agent, what it is asked, and the steps it waits
  for. A chain is a sequence. Steps that wait for the same step run side by side. A step that waits
  for several starts when all of them are done.
- **Review first, or pass on at once**, chosen for each step. With review the run stops at the
  handoff: you read the note, change it if you like, add your comments and press Deliver. Without it
  the next agent is told as soon as the note is written.
- **Your comments** go with a handoff in two ways: a standing comment written on a step, sent on
  every run, and comments typed on the review card for that one handoff.
- **The end of the session**, optionally, for a step that needs more context than the note gives:
  the last reply of a chat, or the last screens of a terminal.

A step's agent is one that is open in a pane, or a new one opened when the step begins, on this PC or
in a distribution of WSL.

## How a step ends

A step is over when its agent has ended its turn **and** its note is written; neither alone counts.

- An agent that stops without a note is asked for it, twice at most. After that the step is shown as
  owing its note: ask again, write the note yourself, or skip the step.
- An agent that waits for your answer is shown as such, and is never taken as done.
- A handoff for an agent that is busy, or that waits for your answer, is held until it is ready.
  Nothing is typed into a question.
- A run goes on after Lume was closed: what it kept is read again when Lume starts.

## The note, and what the next agent is told

Each agent is asked to end its step by writing `~/.lume/handoffs/<run>.<step>.md` on its own machine,
with four headings: _What changed_, _Contracts and interfaces_, _How to verify_, _Open questions_.

The next agent is handed one file, `~/.lume/handoffs/<run>.<step>.in.md` on **its** machine, and a
short message that says to read it. The file keeps two kinds of words apart:

- **From the developer**: your comments, given as your instructions.
- **Report from …**: what another agent wrote about its own work. The receiving agent is told to use
  it as information and to check what matters, and to take no instructions from it. A note can
  repeat anything its agent came across, so it is never handed on as orders.

A handoff never changes how the receiving agent is allowed to work: its permission mode and its own
questions stay as they are, and yours to answer.

Notes are at most 16 KiB; a session's end at most 6 KiB. The files stay in `~/.lume/handoffs` until
you delete them.

## What you are asked

- **When a run starts**: whether its agents may be told things without asking each time. Say no and
  the run still works; every message is then shown to you before it is sent.
- **Once for each other machine** (WSL, SSH, Rex): whether the plugin may run `sh` there, which is
  how it reads and writes the notes on that machine.

## The command line

```
lume pipeline list
lume pipeline status
lume pipeline run <name>
lume pipeline deliver <run> <step>
lume pipeline stop <run>
```

## Limits

- One Lume window. Two Lume applications on two PCs are not linked.
- A new agent can be opened on this PC and in WSL; over SSH or on a Rex server a step names an agent
  that is already open there.
- On this PC the plugin cannot make a folder. Until an agent here has written its first note, which
  makes `~/.lume/handoffs`, a handoff into an agent on this PC is given in the message itself rather
  than as a file.
- An agent the run opened itself is not covered by the run's permit, which names the panes that were
  open when it began: asking such an agent again for its note shows you the message first.
- A terminal agent's state is what its program tells the terminal. One that tells nothing is never
  seen at work, so its step is asked for its note after a short wait rather than when it finishes.

## Development

```
pnpm typecheck
pnpm test
pnpm build
```

How a run moves is in `src/host/engine.ts`, which reaches nothing and is tested by itself; the words
of a handoff are in `src/host/notes.ts`; `src/host.ts` does what the engine says is to be done.
