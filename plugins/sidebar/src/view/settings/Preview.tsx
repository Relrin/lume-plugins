/**
 * The live preview: the sidebar itself, at the settings' word, drawn from the sample in
 * a frame the size of a narrow window. Its presses act on the sample alone: choosing a
 * session selects it, the "+" buttons add to the sample, and nothing reaches the
 * application.
 */

import { useCallback, useMemo, useRef, useState } from "react";

import { CALLS, type Settings } from "../../shared.ts";
import { Sidebar } from "../Sidebar.tsx";
import { type Side, SideFrom } from "../store.tsx";
import { sampleHosts, sampleSnapshot, withSession, withWorkspace } from "./sample.ts";

/** The waiting agent's subagents are on show from the start, as the design has them. */
const OPENED = { a1: true };

export function Preview({ settings }: { settings: Settings }) {
  const [hosts, setHosts] = useState(() => sampleHosts(Date.now()));
  // What the sample is now, for a press that reads it as it changes it.
  const hostsNow = useRef(hosts);
  hostsNow.current = hosts;
  const [focus, setFocus] = useState<string | null>("preview:a1");
  const [pinned, setPinned] = useState<readonly string[]>(["a1"]);

  const run = useCallback((name: string, args?: unknown) => {
    const told = (args ?? {}) as Record<string, unknown>;
    const text = (key: string) => (typeof told[key] === "string" ? (told[key] as string) : "");
    switch (name) {
      case CALLS.activate:
        setFocus(text("pane"));
        return;
      case CALLS.newSession:
      case CALLS.newTerminal: {
        // The new session is the one chosen, as a new tab would be: it stays in sight.
        const made = withSession(hostsNow.current, text("name"), Date.now());
        hostsNow.current = made;
        setHosts(made);
        const fresh = made.flatMap((one) => one.spaces).find((space) => space.name === text("name"))?.items[0];
        if (fresh?.pane !== undefined) setFocus(fresh.pane);
        return;
      }
      case CALLS.emptyWorkspace:
        setHosts((before) => withWorkspace(before, text("host"), "workspace"));
        return;
      case CALLS.openFolder:
        setHosts((before) => withWorkspace(before, "pc", "notes"));
        return;
      case CALLS.pin:
        setPinned((before) =>
          told["on"] === true ? [...before.filter((key) => key !== text("key")), text("key")] : before.filter((key) => key !== text("key")),
        );
        return;
      default:
        // Opening workspaces, showing a server's session, the review: not in a preview.
        return;
    }
  }, []);

  const side: Side = useMemo(
    () => ({
      snapshot: sampleSnapshot(hosts, focus, pinned, settings),
      run,
      ask: async () => null,
      problem: null,
    }),
    [hosts, focus, pinned, settings, run],
  );

  return (
    <div className="st-frame">
      <div className="st-titlebar">
        <span className="st-chip">
          <span className="st-chip-dot" />
          <span className="st-chip-host">devbox-01</span>
          <span className="st-chip-sep">/</span>
          <span>acme</span>
          <span className="st-chip-ms">12 ms</span>
        </span>
      </div>
      <div className="st-frame-body">
        <SideFrom side={side}>
          <Sidebar opened={OPENED} />
        </SideFrom>
      </div>
    </div>
  );
}
