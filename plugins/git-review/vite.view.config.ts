// Builds the plugin's page: one script, `dist/view.js`, and one stylesheet,
// `dist/view.css`, which the pages in `ui/` name. A view's page may load its own files
// and nothing else, and its scripts are plain files: no modules fetched one from
// another, nothing written into the page. So React, the diff library, the highlighter
// and the languages it colours are all bundled into the one script.
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react()],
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
      entry: "src/view/main.tsx",
      formats: ["iife"],
      name: "view",
      fileName: () => "view.js",
      cssFileName: "view",
    },
  },
});
