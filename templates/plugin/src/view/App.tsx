import { Badge, Button, TextArea, useHostEvent, useView, useViewState } from "@lume/plugin-kit";
import { useEffect, useState } from "react";

import { CALLS, EVENTS } from "../shared.ts";

/** What is kept for this view between its runs. */
interface Kept {
  readonly note: string;
}

export function App() {
  const view = useView();
  // The number is the plugin's: asked for once, then heard of whenever it changes.
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    void view.host.call<number>(CALLS.count).then(setCount);
  }, [view]);
  useHostEvent<number>(EVENTS.count, setCount);
  // The note is this view's own: it is there again after a restart.
  const [kept, setKept] = useViewState<Kept>({ note: "" });

  return (
    <main className="app">
      <header className="app-head">
        <h1>__PLUGIN_NAME__</h1>
        <Badge tone="info">{view.place}</Badge>
      </header>
      <p className="lk-muted">
        Counted {count ?? "…"} {count === 1 ? "time" : "times"}, in every open view.
      </p>
      <div>
        <Button variant="primary" onClick={() => void view.host.call(CALLS.add)}>
          Add one
        </Button>
      </div>
      <TextArea
        aria-label="A note kept with this view"
        placeholder="A note kept with this view"
        value={kept.note}
        onChange={(event) => setKept({ note: event.target.value })}
      />
    </main>
  );
}
