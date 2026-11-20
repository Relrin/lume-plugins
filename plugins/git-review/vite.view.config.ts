// Builds the script of one of the plugin's pages, `dist/changes.js` or `dist/review.js`
// as `--mode` says, and the stylesheet they share, `dist/view.css`. A view's page may
// load its own files and nothing else, and its scripts are plain files: no modules
// fetched one from another, nothing written into the page. So each script has all it
// needs bundled into it: React in both, and the diff library, the highlighter and the
// languages it colours in the review's alone.
import { fileURLToPath } from "node:url";

import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const VIEWS = ["changes", "review"];

export default defineConfig(({ mode }) => {
  if (!VIEWS.includes(mode)) throw new Error(`--mode is one of: ${VIEWS.join(", ")}`);
  return {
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
        entry: `src/view/${mode}Page.tsx`,
        formats: ["iife"],
        name: "view",
        fileName: () => `${mode}.js`,
        cssFileName: "view",
      },
    },
  };
});
