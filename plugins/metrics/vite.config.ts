// Builds the plugin's code into one script, `dist/host.js`, with its source map beside
// it. Lume runs the script as it is, with no modules and no Node or browser built-ins,
// so everything it imports is bundled in and the output is a plain script.
import { defineConfig } from "vite";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: true,
    target: "es2022",
    minify: false,
    sourcemap: true,
    lib: {
      entry: "src/host.ts",
      formats: ["iife"],
      name: "metrics",
      fileName: () => "host.js",
    },
  },
});
