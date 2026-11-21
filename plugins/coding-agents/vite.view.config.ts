// Builds the script and the stylesheet of one of the plugin's pages, `dist/chat.js` and
// `dist/chat.css` or `dist/settings.js` and `dist/settings.css`, as `--mode` says. A
// view's page may load its own files and nothing else, and its scripts are plain files:
// no modules fetched one from another, nothing written into the page. So each script
// has all it needs bundled into it: React in both, and in the chat's the Markdown
// reader, the diff library, the highlighter with the languages it colours, and the
// diagram drawer.
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const VIEWS = ["chat", "settings"];

// The stylesheet of Prose UI declares its colours on the page's root, each worked out
// there from the others, and follows the system's light or dark. A chat's colours are
// the window's: so the declarations are moved onto the chat's own element, where the
// window's colours are set over them before the rest is worked out, and the parts
// that follow the system are taken out.
const proseOnTheChat = {
  name: "prose-on-the-chat",
  enforce: "pre" as const,
  transform(code: string, id: string) {
    if (!id.split("\\").join("/").includes("@prose-ui/style/dist/prose-ui.css")) return null;
    return code
      .replaceAll(":root", ".ca")
      .replaceAll("@media (prefers-color-scheme: dark)", "@media not all")
      .replaceAll(":is(.dark)", ".ca-not-used");
  },
};

export default defineConfig(({ mode }) => {
  if (!VIEWS.includes(mode)) throw new Error(`--mode is one of: ${VIEWS.join(", ")}`);
  return {
    plugins: [proseOnTheChat, react()],
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
    resolve: {
      alias: [
        // Only the languages in `src/view/langs.ts`, not every one the highlighter has.
        { find: /^shiki\/langs$/, replacement: here("./src/view/langs.ts") },
        // The compiled engine, which the page's policy would not let run.
        { find: /^shiki\/wasm$/, replacement: here("./build/empty.ts") },
        { find: /^shiki\/engine\/oniguruma$/, replacement: here("./build/empty.ts") },
      ],
    },
    build: {
      outDir: "dist",
      // The plugin's code was built into the same folder just before.
      emptyOutDir: false,
      target: "es2022",
      minify: true,
      sourcemap: false,
      lib: {
        entry: `src/view/${mode}/page.tsx`,
        formats: ["iife"],
        name: "view",
        fileName: () => `${mode}.js`,
        cssFileName: mode,
      },
    },
  };
});
