// Builds the plugin's page: one script, `dist/view.js`, and one stylesheet,
// `dist/view.css`, which `ui/index.html` names. A view's page may load its own files
// and nothing else, and its scripts are plain files: no modules fetched one from
// another, nothing written into the page. So React and everything else the view
// imports is bundled into the one script.
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// `--mode settings` builds the settings page, `dist/settings.js` and `dist/settings.css`,
// which `ui/settings.html` names; any other mode the sidebar.
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    outDir: "dist",
    // The plugin's code was built into the same folder just before.
    emptyOutDir: false,
    target: "es2022",
    minify: true,
    sourcemap: false,
    lib: {
      entry: mode === "settings" ? "src/view/settings/main.tsx" : "src/view/main.tsx",
      formats: ["iife"],
      name: mode === "settings" ? "settings" : "view",
      fileName: () => (mode === "settings" ? "settings.js" : "view.js"),
      cssFileName: mode === "settings" ? "settings" : "view",
    },
  },
}));
