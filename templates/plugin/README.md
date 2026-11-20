# __PLUGIN_NAME__

A Lume plugin with a panel and a pane view.

- `plugin.toml`: the manifest.
- `src/host.ts`: the plugin's code, built into `dist/host.js`.
- `src/view/`: the page both views show, built into `dist/view.js` and `dist/view.css`.
- `ui/index.html`: the page itself, which names those two files.
- `src/shared.ts`: the names the code and the page call each other by.

```sh
pnpm install
pnpm build
pnpm typecheck
lume plugin link .
```

`lume plugin link` uses the plugin from this folder, and follows it as it is built again.
