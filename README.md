# Lume add-ons

Plugins for the [Lume](https://github.com/Relrin/lume) terminal, one folder each under
`plugins/`.

| Plugin | What it adds |
|---|---|
| [`plugins/git-review`](plugins/git-review) | Review, stage and commit changes: diffs with accept and reject, notes for your agents, history, stashes, review by agent session, and other agents asked to review with their findings on the lines; also tells other plugins the state of any repository, a branch's pull request and how each session's review stands |
| [`plugins/coding-agents`](plugins/coding-agents) | Your coding agents as terminals or as chats (Markdown, diffs, diagrams, approvals) with a switch between the two; also tells other plugins how each agent session stands, and lets them send an agent text, with your say each time |
| [`plugins/pipelines`](plugins/pipelines) | Coding agents run in sequence or side by side, on this PC, in WSL or over SSH, each handing the next a note of what it did: at once, or after you have read it, changed it and added your comments; "Hand off to…" in a pane's menu for two agents without a pipeline; `lume pipeline` on the command line |
| [`plugins/sidebar`](plugins/sidebar) | Your machines, their workspaces and what runs in them, beside the panes: agents by what they are doing, with their subagents, each workspace's branch, changes, commits and pull request with a row per worktree, Rex servers' sessions, pinned rows, a new workspace or session from a press; a settings page with a live preview |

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

`vendor/` holds the typings and the kit as packages, `@lume/plugin-api` and
`@lume/plugin-kit`. It is not kept in the repository. `vendor.lock.json` names the release
of Lume they come from and the SHA-256 of each file, and `scripts/vendor.mjs` puts them
there. It runs before every `pnpm install`:

- a package that is in `vendor/` and is the one the lock names is used as it is;
- one that is missing is fetched from that release of Lume, and kept only if its hash is
  the one named;
- one that is there and is another is kept, with a warning: it is one you packed
  yourself, from a Lume you are working on. Where `CI` is set this is a failure, so what
  is built for others is built against what the lock names.

```sh
pnpm vendor --check            # how vendor/ stands, changing nothing
pnpm vendor --fetch            # fetch what the lock names again
pnpm vendor --record <tag>     # name a release, with the hashes of what is in vendor/
```

To work against a Lume that is not released, run `cargo xtask api --pack` in Lume's
repository and copy `target/plugin-api/*.tgz` and `target/plugin-kit/*.tgz` into
`vendor/`. When that Lume is released, put its tag and the hashes its release lists
(`plugin-packages.sha256`) into the lock, run `pnpm vendor --fetch` and `pnpm install`,
and keep the lock and `pnpm-lock.yaml` that result.

`dist/` of each plugin is kept in the repository on purpose: Lume installs a plugin from
git as it is fetched and builds nothing, so the built files have to be there.
