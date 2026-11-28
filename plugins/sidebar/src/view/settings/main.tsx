/**
 * The Sidebar page of the settings. It connects to the window first, which gives it its
 * way to the plugin's code and the window's look, then draws the page.
 */

import "@lume/plugin-kit/kit.css";
import "../sidebar.css";
import "./settings.css";

import { connect, ViewProvider } from "@lume/plugin-kit";
import { createRoot } from "react-dom/client";

import { Page } from "./Page.tsx";

void connect().then((view) => {
  const root = document.getElementById("root");
  if (root === null) {
    view.fail("the page has no root element");
    return;
  }
  createRoot(root).render(
    <ViewProvider view={view}>
      <Page />
    </ViewProvider>,
  );
});
