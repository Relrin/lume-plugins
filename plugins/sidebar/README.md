# Sidebar

The machines you work on, their workspaces and what runs in them, in a panel beside
the panes.

- **This PC** lists every workspace. An open one shows the terminals in it; a closed
  one is opened when you choose it, its tabs added after the ones already there.
- **Each Rex server** lists its sessions. Choosing one shows it in the window, as the
  title bar's selector does. A server that is offline says so.
- **SSH and WSL machines** that sessions are on are listed too. Their terminals sit under
  the workspace they are in, with the machine named below their title.
- Choosing a terminal shows its tab and gives it the keyboard. Whichever pane has the
  keyboard is marked in the list.
- A machine's **+** opens a workspace on it:
  - **Open folder…** (on this PC only);
  - **Empty workspace**, which starts with one terminal. On a Rex server it is a new
    session.
- A workspace's **+** opens a new terminal in it.
- Right-click a terminal to pin it. Pinned rows are listed first.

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

With `quiet` on (the `balanced` and `minimal` presets), idle terminals fold into one
"n quiet" row. The terminal with the keyboard and pinned ones stay in sight.

## Permissions

| Permission | For |
|---|---|
| `workspace.read` | the machines, the workspaces, the sessions and the pane with the keyboard |
| `layout.write` | showing a pane, opening a workspace or a folder, and folding the panel |
| `hosts.show` | showing a Rex server's session when you choose it |
| `sessions.spawn` | a new terminal from a workspace's **+** |
| `services.use` | what `addons.coding-agents` and `addons.git-review` offer, when they are installed |

## Building

```sh
pnpm install
pnpm build
pnpm typecheck
pnpm test
lume plugin link .
```

`dist/` is kept in the repository: Lume installs from git and builds nothing.
