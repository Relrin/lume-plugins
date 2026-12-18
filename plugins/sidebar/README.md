# Sidebar

The machines you work on, their workspaces and what runs in them, in a panel beside
the panes.

- **This PC** lists every workspace. An open one shows the terminals in it; a closed
  one is opened when you choose it, its tabs added after the ones already there.
- **Each Rex server** lists its sessions, with how long a message to it takes. Choosing
  one shows it in the window, as the title bar's selector does. A server that is not
  reached says how it stands:
  - **reconnecting…** while Lume reaches it again by itself;
  - **offline**, with **Reconnect now**, once Lume gave up. The row's tooltip says why;
  - **Connect**, for one nothing asked to reach yet.

  A server whose connection would not be encrypted is connected to from the title bar,
  where you agree to that.
- **SSH and WSL machines** that sessions are on are listed too. Their terminals sit under
  the workspace they are in, with the machine named below their title.
- **Agents** (with the Coding agents add-on) are listed under the workspace their pane is
  in, chats and agents in terminals alike, with how each stands:
  - an amber dot: it needs you (a question is open, or its terminal rang the bell or its
    program failed since you looked at it);
  - a spinner: it is working;
  - a green light: it is ready. Its turn ended, and it waits for your next message, whether
    you looked at it or not, until it works again;
  - a ring: idle (before its first turn, or its program ended).

  Each says how long it has been so. The agents that wait are counted at the top, and on
  their workspace's row. An agent's subagents (Claude Code's tasks, for one) open under it
  from the arrow at its right.
- The **Agents** tab lists every agent by how it stands: Needs you, Working, Ready, Idle.
- Choosing a terminal or an agent shows its tab and gives it the keyboard. Whichever pane
  has the keyboard is marked in the list.
- A machine's **+** opens a workspace on it:
  - **Open folder…** (on this PC only);
  - **Empty workspace**, which starts with one terminal. On a Rex server it is a new
    session.
- A workspace's **+** starts a new agent session in it, with the profile new sessions use,
  or a terminal where there is no Coding agents add-on. On a Rex server's session it opens
  a terminal there: agents run on this PC only, and the button says so.
- Right-click a row to pin it. Pinned rows are listed first.
- Right-click a workspace for its menu: switch to it, a new terminal, rename it, close or
  delete it, or give its letter a color from the **Color** row: one of the theme's, or your
  own from the last swatch, which opens a picker (a square and a hue bar, or a hex typed in).
  The first swatch goes back to the color its name gives it. The color stays with the
  workspace when it is renamed.
- Right-click an agent, or press F2 on it, to **rename** it in place: Enter keeps the name,
  Escape gives it up. The name is the session's from then on, in the list and on its tab. An
  agent that keeps titles of its own (Claude Code, for one) is given the name too, and lists
  the session by it when you look for it later. **Use the agent's name** takes yours away.
- **Git** (with the Git review add-on): a workspace's row says what its repository's
  branch has, in that order:
  - the branch's name;
  - `●3`, files with changes;
  - `↑1`, commits to push;
  - `↓2`, commits to pull;
  - `#57`, its open pull request, where `gh` is installed and signed in. Pressing the number
    opens it in the browser.

  Each other worktree of the repository gets a row of its own, with the terminals and
  agents whose folder is in it listed below it. A lock says git can't run on the
  workspace's machine. An amber lock can be pressed: it asks you to allow git there, or
  has you sign in to the machine, as the review's own buttons do. A grey one says why in
  its tooltip (the machine is not connected, say).
- **Review** (with the Git review add-on): an agent or subagent that is done and changed
  files says **Ready for review** while some of them still have changes to decide, and
  shows a check once all are decided. This shows on the rows under a workspace, and in the
  Agents tab. While the review is open, pressing such a row lists that session's files
  alone in the review, and pressing it again lists every file.

  An agent the review asked to review a session's changes is listed right under that
  session, before its subagents, not as an agent of its own: the reviewer's sign (✳ Claude
  Code, ◎ Codex, ▢ OpenCode, π Pi), "Review: …", a spinner while it works and the number
  of its findings once done. Pressing it shows its first finding, or its chat while it works.

With `layout = "split"` the workspaces' names are listed above and the sessions below,
with a divider between that can be dragged, or moved with the arrow keys. Below, **This
workspace** lists the picked workspace's sessions and **All agents** every agent by how
it stands. Picking a workspace marks the session there that most needs you.

**Toggle sidebar** folds the panel away and back. On a Mac it is ⌘B; elsewhere it has no
key until you give it one.

## Settings

**Settings › Plugins › Sidebar** sets all of them, beside a live preview: the sidebar at
its real width with a sample of machines, workspaces and agents in every state. The
preview is live: open subagents, unfold quiet rows, switch tabs, or press a "+"; nothing
of it reaches your workspaces. Each change is written to the configuration at once, and
the sidebar follows.

- **Position**: left, right or hidden, in every window, and in windows opened later.
  Dragging the panel elsewhere moves it in that window only.
- **Agents layout**: in a tab, or split below the workspaces.
- **Detail**: a preset, then the six switches it sets. Flipping a switch away from the
  preset shows "custom"; picking a preset again clears the switches.
- **Density**: compact or comfortable rows.
- **Plain terminals**: terminals listed under their workspace too.

They live under `[plugins."addons.sidebar"]` in the configuration:

| Key | Values | Default |
|---|---|---|
| `position` | `left`, `right`, `hidden` | `left` |
| `detail` | `detailed`, `balanced`, `minimal` | `balanced` |
| `density` | `compact`, `comfortable` | `comfortable` |
| `layout` | `tabs`, `split` | `tabs` |
| `overrides` | a table of `branch`, `git`, `pr`, `time`, `subs`, `quiet` switches, each set apart from the preset | `{}` |
| `terminals` | whether plain terminals are listed under their workspace | `false` |

With `quiet` on (the `balanced` and `minimal` presets), done and idle rows fold into one
"n quiet" row. What needs you, what works, the row with the keyboard and pinned ones stay
in sight. `time` shows how long each agent has been in its state, and `subs` its
subagents. `git` shows the changes and the commits to push and pull, `pr` the pull
request, and `branch` the branch's name with a row per worktree (only `detailed` has it):
without it, what runs in a worktree is listed with the workspace's own.

## Permissions

| Permission | For |
|---|---|
| `workspace.read` | the machines, the workspaces, the sessions and panes, and the pane with the keyboard |
| `layout.write` | showing a pane, opening a workspace or a folder, folding and placing the panel, and opening a pull request in the browser |
| `hosts.show` | showing a Rex server's session when you choose it, and connecting to a server again from its row |
| `sessions.spawn` | a new terminal from a workspace's **+** |
| `services.use` | the agent sessions of `addons.coding-agents` and a new one, and the repositories' state and pull requests from `addons.git-review`, and its question to let git run on a machine, when they are installed |

## Building

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
lume plugin link .
```

`dist/` is kept in the repository: Lume installs from git and builds nothing.
