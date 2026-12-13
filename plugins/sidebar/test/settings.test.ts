// The Sidebar page: which preset its switches make, what flipping one writes, the
// preview's sample and what its presses do, and the plugin's code writing and placing.
import { beforeAll, describe, expect, it } from "vitest";

import { settingsOf } from "../src/model.ts";
import { CALLS, DEFAULT_SETTINGS, EVENTS, flagsOf, overridesWith, presetOf, type Settings } from "../src/shared.ts";
import { agentRows, EMPTY_UI, type Row, workspaceRows } from "../src/view/rows.ts";
import { sampleHosts, sampleSnapshot, withSession, withWorkspace } from "../src/view/settings/sample.ts";
import { type FakeLume, installLume, settle } from "./support/lume.ts";

const with_ = (change: Partial<Settings>): Settings => ({ ...DEFAULT_SETTINGS, ...change });

describe("the presets and the switches", () => {
  it("say which preset the switches make, or none", () => {
    expect(presetOf(flagsOf(with_({ detail: "detailed" })))).toBe("detailed");
    expect(presetOf(flagsOf(with_({ detail: "balanced", overrides: { time: false } })))).toBeNull();
    // Switches that happen to make another preset press that one.
    expect(presetOf(flagsOf(with_({ detail: "balanced", overrides: { git: false, pr: false, time: false, subs: false } })))).toBe(
      "minimal",
    );
  });

  it("keep an override only where it differs from the preset", () => {
    const balanced = with_({ detail: "balanced" });
    expect(overridesWith(balanced, "time", false)).toEqual({ time: false });
    expect(overridesWith(with_({ detail: "balanced", overrides: { time: false } }), "time", true)).toEqual({});
    expect(overridesWith(with_({ detail: "balanced", overrides: { time: false } }), "branch", true)).toEqual({
      time: false,
      branch: true,
    });
  });

  it("read the position, and anything else as the default", () => {
    expect(settingsOf({ position: "right" }).position).toBe("right");
    expect(settingsOf({ position: "hidden" }).position).toBe("hidden");
    expect(settingsOf({ position: "top" }).position).toBe("left");
  });
});

function kinds(rows: Row[]): Set<string> {
  const found = new Set<string>();
  for (const row of rows) {
    found.add(row.type);
    if (row.type === "space") {
      if (row.git) found.add("git");
      if (row.pr) found.add("pr");
      if (row.branch) found.add("branch-name");
      if (row.chip) found.add("chip");
    }
    if (row.type === "item" && row.review?.mark) found.add(row.review.mark);
    if (row.type === "item" && row.needsYou) found.add("needs-you");
  }
  return found;
}

describe("the preview's sample", () => {
  const now = 1_000_000_000;
  const hosts = sampleHosts(now);

  it("shows every kind of row the sidebar has, at the detailed preset", () => {
    const snapshot = sampleSnapshot(hosts, "preview:a1", ["a1"], with_({ detail: "detailed" }));
    const shown = kinds(workspaceRows(snapshot, { ...EMPTY_UI, expanded: { a1: true } }));
    for (const kind of ["host", "space", "item", "sub", "reviewer", "branch", "section", "git", "pr", "branch-name", "ready", "reviewed", "needs-you"]) {
      expect(shown.has(kind), kind).toBe(true);
    }
    expect(kinds(agentRows(snapshot, EMPTY_UI)).has("section")).toBe(true);
  });

  it("gets a workspace or a session from a press, and only the sample changes", () => {
    const more = withWorkspace(hosts, "devbox", "workspace");
    expect(more[1]!.spaces.map((space) => space.name)).toEqual(["infra", "ml-train", "workspace"]);
    expect(withWorkspace(more, "devbox", "workspace")[1]!.spaces.at(-1)!.name).toBe("workspace-2");
    const session = withSession(hosts, "web", now);
    expect(session[0]!.spaces[1]!.items.map((item) => item.title)).toEqual(["New session", "Checkout redesign"]);
    expect(withSession(session, "web", now)[0]!.spaces[1]!.items[0]!.title).toBe("New session 2");
    expect(hosts[0]!.spaces[1]!.items).toHaveLength(1);
  });
});

describe("the plugin's code and the page", () => {
  let fake: FakeLume;

  beforeAll(async () => {
    fake = installLume();
    fake.settings = { position: "right" };
    await import("../src/host.ts");
    await settle(20);
  });

  it("moves the sidebar where the settings say when it starts, and leaves it open or put away", () => {
    expect(fake.commands).toContainEqual({
      id: "lume.panel.place",
      args: { panel: "addons.sidebar.sidebar", area: "right", open: false },
    });
  });

  it("gives the page the settings, and writes one at a time", async () => {
    expect(await fake.call<Settings>(CALLS.settings)).toMatchObject({ position: "right", detail: "balanced" });
    await fake.call(CALLS.setSetting, { key: "detail", value: "minimal" });
    await fake.call(CALLS.setSetting, { key: "overrides", value: null });
    expect(fake.settingsSet).toEqual([
      { key: "detail", value: "minimal" },
      { key: "overrides", value: null },
    ]);
    await expect(fake.call(CALLS.setSetting, { key: "theme", value: "x" })).rejects.toMatchObject({ code: "invalid" });
  });

  it("tells the page each change, and moves the sidebar when its position changes", async () => {
    const before = fake.commands.length;
    await fake.call(CALLS.setSetting, { key: "position", value: "hidden" });
    await settle(10);
    expect(fake.commands.slice(before)).toContainEqual({
      id: "lume.panel.place",
      args: { panel: "addons.sidebar.sidebar", area: "hidden", open: true },
    });
    const told = fake.posts.filter((post) => post.event === EVENTS.settings).at(-1)?.payload as Settings;
    expect(told.position).toBe("hidden");
    // A change of anything else leaves it where it is.
    const after = fake.commands.length;
    await fake.call(CALLS.setSetting, { key: "density", value: "compact" });
    await settle(10);
    expect(fake.commands.slice(after).some((one) => one.id === "lume.panel.place")).toBe(false);
  });
});
