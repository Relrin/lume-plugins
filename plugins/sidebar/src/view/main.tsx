/**
 * The sidebar's page. It connects to the window first, which gives it its way to the
 * plugin's code and the window's look, and then draws the sidebar.
 */

import "@lume/plugin-kit/kit.css";
import "./sidebar.css";

import { connect, ViewProvider } from "@lume/plugin-kit";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { Sidebar } from "./Sidebar.tsx";
import { SideProvider } from "./store.tsx";

/** Says what went wrong where the sidebar would be, when drawing it failed. */
class Failed extends Component<{ children: ReactNode }, { message: string | null }> {
  override state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div className="sb-empty" role="alert">
        The sidebar could not be drawn: {this.state.message}
        <div>
          <button type="button" className="sb-btn sb-retry" onClick={() => this.setState({ message: null })}>
            Try again
          </button>
        </div>
      </div>
    );
  }
}

void connect().then((view) => {
  const root = document.getElementById("root");
  if (root === null) {
    view.fail("the page has no root element");
    return;
  }
  createRoot(root).render(
    <ViewProvider view={view}>
      <Failed>
        <SideProvider>
          <Sidebar />
        </SideProvider>
      </Failed>
    </ViewProvider>,
  );
});
