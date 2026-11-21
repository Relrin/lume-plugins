# Lume add-ons

Plugins for the [Lume](https://github.com/Relrin/lume) terminal, one folder each under
`plugins/`.

| Plugin | What it adds |
|---|---|
| [`plugins/metrics`](plugins/metrics) | Meters for the processor, memory, graphics card and network in the status bar or the top bar |
| [`plugins/git-review`](plugins/git-review) | Review, stage and commit changes: diffs with accept and reject, notes for your agents, history, stashes |
| [`plugins/coding-agents`](plugins/coding-agents) | Your coding agents as terminals or as chats (Markdown, diffs, diagrams, approvals) with a switch between the two; also lets other plugins send an agent text, with your say each time |

## Working on a plugin

Each plugin is written in TypeScript against `@lume/plugin-api`, the typings of the API
Lume gives a plugin's code, and built with Vite into one script.

```sh
pnpm install
pnpm build       # every plugin
pnpm typecheck
```

A plugin with views of its own (a panel, a view in a pane) builds them with
`@lume/plugin-kit`. `pnpm new <name>` makes such a plugin in `plugins/<name>` from
`templates/plugin`.

`vendor/` holds the typings and the kit as packages, made in Lume's repository with
`cargo xtask api --pack`; copy new ones there when Lume's API or the kit changes.
