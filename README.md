# Lume add-ons

Plugins for the [Lume](https://github.com/Relrin/lume) terminal, one folder each under
`plugins/`.

| Plugin | What it adds |
|---|---|
| [`plugins/metrics`](plugins/metrics) | Meters for the processor, memory, graphics card and network in the status bar or the top bar |

## Working on a plugin

Each plugin is written in TypeScript against `@lume/plugin-api`, the typings of the API
Lume gives a plugin's code, and built with Vite into one script.

```sh
pnpm install
pnpm build       # every plugin
pnpm typecheck
```

`vendor/` holds the typings as a package, made in Lume's repository with
`cargo xtask api --pack`; copy a new one there when Lume's API changes.
