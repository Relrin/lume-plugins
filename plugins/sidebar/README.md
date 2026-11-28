# Sidebar

The machines you work on, their workspaces and what runs in them, in a panel beside
the panes.

- **This PC** lists every workspace. An open one shows the terminals in it; a closed
  one is opened when you choose it, its tabs added after the ones already there.
- **Each Rex server** lists its sessions. Choosing one shows it in the window, as the
  title bar's selector does. A server that is offline says so.
- **SSH and WSL machines** that sessions are on are listed too. Their terminals sit under
  the workspace they are in, with the machine named below their title.
- **Agents** (with the Coding agents add-on) are listed under the workspace their pane is
  in, chats and agents in terminals alike, with how each stands:
  - an amber dot: it needs you (a question is open, or its terminal rang the bell);
  - a spinner: it is working;
  - a blue dot: it is done, and you have not looked at it since. Looking at its pane
    makes it idle;
  - a ring: idle.

  Each says how long it has been so. The agents that wait are counted at the top, and on
  their workspace's row. An agent's subagents (Claude Code's tasks, for one) open under it
  from the arrow at its right.
- The **Agents** tab lists every agent by how it stands: Needs you, Working, Done, Idle.
- Choosing a terminal or an agent shows its tab and gives it the keyboard. Whichever pane
  has the keyboard is marked in the list.
- A machine's **+** opens a workspace on it:
  - **Open folder…** (on this PC only);
  - **Empty workspace**, which starts with one terminal. On a Rex server it is a new
    session.
- A workspace's **+** starts a new agent session in it, with the profile new sessions use,
  or a terminal where there is no Coding agents add-on.
- Right-click a row to pin it. Pinned rows are listed first.

With `layout = "split"` the workspaces' names are listed above and the sessions below,
with a divider between that can be dragged, or moved with the arrow keys. Below, **This
workspace** lists the picked workspace's sessions and **All agents** every agent by how
it stands. Picking a workspace marks the session there that most needs you.

**Toggle sidebar** folds the panel away and back. On a Mac it is ⌘B; elsewhere it has no
key until you give it one.

## Settings

Under `[plugins."addons.sidebar"]` in the configuration:

| Key | Values | Default |
|---|---|---|
| `detail` | `detailed`, `balanced`, `minimal` | `balanced` |
| `density` | `compact`, `comfortable` | `comfortable` |
| `layout` | `tabs`, `split` | `tabs` |
| `overrides` | a table of `branch`, `git`, `pr`, `time`, `subs`, `quiet` switches, each set apart from the preset | `{}` |
| `terminals` | whether plain terminals are listed under their workspace | `false` |

With `quiet` on (the `balanced` and `minimal` presets), done and idle rows fold into one
"n quiet" row. What needs you, what works, the row with the keyboard and pinned ones stay
in sight. `time` shows how long each agent has been in its state, and `subs` its
subagents.

## Permissions

| Permission | For |
|---|---|
| `workspace.read` | the machines, the workspaces, the sessions and panes, and the pane with the keyboard |
| `layout.write` | showing a pane, opening a workspace or a folder, and folding the panel |
| `hosts.show` | showing a Rex server's session when you choose it |
| `sessions.spawn` | a new terminal from a workspace's **+** |
| `services.use` | the agent sessions of `addons.coding-agents` and a new one, and what `addons.git-review` offers, when they are installed |

## Building

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
lume plugin link .
```

`dist/` is kept in the repository: Lume installs from git and builds nothing.
