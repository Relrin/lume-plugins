/**
 * The page's script. It connects to the window first: that gives the view its way to
 * the plugin's code and sets the window's look on the page, so the first thing drawn
 * is drawn in the user's theme.
 */

import "@lume/plugin-kit/kit.css";
import "./view.css";

import { connect, ViewProvider } from "@lume/plugin-kit";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";

void connect().then((view) => {
  const root = document.getElementById("root");
  if (root === null) {
    view.fail("the page has no root element");
    return;
  }
  createRoot(root).render(
    <ViewProvider view={view}>
      <App />
    </ViewProvider>,
  );
});
