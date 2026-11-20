/**
 * The page's script, for both of the plugin's views: the review, in a pane, and the
 * changes, in a panel. It connects to the window first, which gives the view its way
 * to the plugin's code and sets the window's look on the page, and then draws the one
 * the window says this page is.
 */

import "@lume/plugin-kit/kit.css";
import "./view.css";

import { connect, ViewProvider } from "@lume/plugin-kit";
import { Component, type ReactNode } from "react";
import { createRoot } from "react-dom/client";

import { VIEWS } from "../shared.ts";
import { ChangesView } from "./Changes.tsx";
import { ReviewView } from "./Review.tsx";
import { ReviewProvider } from "./store.tsx";

/** Says what went wrong where the view would be, when drawing it failed. */
class Failed extends Component<{ children: ReactNode }, { message: string | null }> {
  override state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override render() {
    if (this.state.message === null) return this.props.children;
    return (
      <div className="rv-allclear" role="alert">
        This view could not be drawn: {this.state.message}
        <div>
          <button type="button" className="rv-btn" onClick={() => this.setState({ message: null })}>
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
  document.documentElement.dataset["view"] = view.view;
  createRoot(root).render(
    <ViewProvider view={view}>
      <Failed>
        <ReviewProvider>
          {view.view === VIEWS.changes ? <ChangesView /> : <ReviewView />}
        </ReviewProvider>
      </Failed>
    </ViewProvider>,
  );
});
