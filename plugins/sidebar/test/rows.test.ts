import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, type Host, type Item, type ItemState, type Settings, type Snapshot, type Space } from "../src/shared.ts";
import {
  agentCounts,
  agentRows,
  ago,
  EMPTY_UI,
  heightOf,
  mostUrgent,
  optionsOf,
  type Row,
  sessionsTitle,
  spaceMenu,
  splitBottomRows,
  splitTopRows,
  type Ui,
  workspaceRows,
} from "../src/view/rows.ts";

function terms(name: string, count: number): Item[] {
  return Array.from({ length: count }, (_, at) => ({
    key: `${name}-${at}`,
    type: "term" as const,
    title: `${name} ${at}`,
    pane: `${name}-p${at}`,
    state: "idle" as const,
    subs: [],
  }));
}

function agent(key: string, state: ItemState, since: number, more: Partial<Item> = {}): Item {
  return { key, type: "agent", title: key, pane: `pane-${key}`, state, since, tile: "claude", kindLabel: "Claude Code", subs: [], ...more };
}

function space(name: string, items: Item[], open = true, current = false): Space {
  return { key: `local:${name}`, name, letter: name[0]!.toUpperCase(), tint: 0, open, current, items };
}

const pc: Host = {
  id: "local",
  kind: "local",
  label: "This PC",
  meta: "local",
  adds: true,
  spaces: [space("acme", terms("acme", 3)), space("web", terms("web", 1))],
};
const box: Host = { id: "rex:box", kind: "rex", label: "box", meta: "Rex · 4 ms", adds: true, spaces: [] };

function snapshot(settings: Partial<Settings> = {}, change: Partial<Snapshot> = {}): Snapshot {
  return {
    revision: 1,
    hosts: [pc, box],
    focus: null,
    pinned: [],
    colours: {},
    settings: { ...DEFAULT_SETTINGS, terminals: true, ...settings },
    agents: "on",
    git: "missing",
    ...change,
  };
}

/** The sidebar of the canvas: two workspaces of agents, one waiting with two subagents. */
const SUBS = [
  { key: "t:a", title: "Audit billing tests", state: "work" as const, since: 1 },
  { key: "t:b", title: "Update API schema", state: "done" as const, since: 2 },
];
const acme = space(
  "acme-api",
  [
    agent("a1", "wait", 100, { title: "Fix regional tax rounding", subs: SUBS }),
    agent("a6", "done", 90),
    agent("a8", "done", 80),
    agent("a7", "idle", 70, { tile: "codex", kindLabel: "Codex" }),
    ...terms("acme", 1),
  ],
  true,
  true,
);
const web = space("web", [agent("a3", "work", 60)]);
const agents: Host = { ...pc, spaces: [acme, web] };

function withAgents(settings: Partial<Settings> = {}, change: Partial<Snapshot> = {}): Snapshot {
  return snapshot({ terminals: false, ...settings }, { hosts: [agents, box], ...change });
}

function shape(rows: Row[]): string[] {
  return rows.map((row) => {
    switch (row.type) {
      case "section":
        return `section ${row.label} ${row.count}${row.collapsed ? " folded" : ""}`;
      case "host":
        return `host ${row.host.label}`;
      case "option":
        return `option ${row.option}`;
      case "space":
        return `space ${row.space.name}${row.chip ? ` waiting ${row.waiting}` : ""}${row.picked ? " picked" : ""}`;
      case "item":
        return `${row.key.startsWith("pinned:") ? "pinned " : ""}item ${row.item.title}${row.selected ? " *" : ""}${row.needsYou ? " needs-you" : ""}${row.subsOpen === null ? "" : row.subsOpen ? " [-]" : " [+]"}${row.sub === undefined ? "" : ` (${row.sub})`}`;
      case "sub":
        return `sub ${row.sub.title}`;
      case "quiet":
        return `quiet ${row.count}${row.open ? " open" : ""}`;
    }
  });
}

const ui = (change: Partial<Ui> = {}): Ui => ({ ...EMPTY_UI, ...change });

describe("the Workspaces tab", () => {
  it("lists every machine and workspace, and terminals only when asked to", () => {
    expect(shape(workspaceRows(snapshot({ terminals: false }), ui()))).toEqual([
      "host This PC",
      "space acme",
      "space web",
      "host box",
    ]);
  });

  it("folds idle terminals into one row, keeping the one with the keyboard", () => {
    const rows = workspaceRows(snapshot({}, { focus: { pane: "acme-p1" } }), ui());
    expect(shape(rows)).toEqual([
      "host This PC",
      "space acme",
      "item acme 1 *",
      "quiet 2",
      "space web",
      "quiet 1",
      "host box",
    ]);
  });

  it("unfolds them, and lists them all when the preset folds nothing", () => {
    const unfolded = workspaceRows(snapshot(), ui({ quiet: { "local:web": true } }));
    expect(shape(unfolded).slice(3, 6)).toEqual(["space web", "item web 0", "quiet 1 open"]);
    const detailed = workspaceRows(snapshot({ detail: "detailed" }), ui());
    expect(shape(detailed)).toEqual([
      "host This PC",
      "space acme",
      "item acme 0",
      "item acme 1",
      "item acme 2",
      "space web",
      "item web 0",
      "host box",
    ]);
    const overridden = workspaceRows(snapshot({ overrides: { quiet: false } }), ui());
    expect(shape(overridden)).toEqual(shape(detailed));
  });

  it("folds a workspace away", () => {
    const rows = workspaceRows(snapshot({ detail: "detailed" }), ui({ collapsed: { "local:acme": true } }));
    expect(shape(rows)).toEqual(["host This PC", "space acme", "space web", "item web 0", "host box"]);
  });

  it("shows pinned terminals first, and keeps them in their workspace", () => {
    const rows = workspaceRows(snapshot({}, { pinned: ["acme-2"] }), ui());
    expect(shape(rows).slice(0, 4)).toEqual(["section Pinned 1", "pinned item acme 2 (acme)", "host This PC", "space acme"]);
    expect(shape(rows)).toContain("item acme 2");
    const folded = workspaceRows(snapshot({}, { pinned: ["acme-2"] }), ui({ collapsed: { pinned: true } }));
    expect(shape(folded)[1]).toBe("host This PC");
  });

  it("opens a machine's menu with what can be done there", () => {
    expect(optionsOf("local")).toEqual(["folder", "empty"]);
    expect(optionsOf("wsl")).toEqual(["folder", "empty"]);
    expect(optionsOf("rex")).toEqual(["empty"]);
    expect(optionsOf("ssh")).toEqual([]);
    const rows = workspaceRows(snapshot({ terminals: false }), ui({ menu: "local" }));
    expect(shape(rows).slice(0, 3)).toEqual(["host This PC", "option folder", "option empty"]);
    const options = rows.filter((row) => row.type === "option");
    expect(options.map((row) => [row.first, row.last])).toEqual([
      [true, false],
      [false, true],
    ]);
    const onBox = workspaceRows(snapshot({ terminals: false }), ui({ menu: "rex:box" }));
    expect(shape(onBox).slice(-2)).toEqual(["host box", "option empty"]);
  });
});

describe("agents under their workspace", () => {
  it("are listed with what needs the user, the quiet ones folded, as the canvas has them", () => {
    expect(shape(workspaceRows(withAgents(), ui()))).toEqual([
      "host This PC",
      "space acme-api waiting 1",
      "item Fix regional tax rounding [+]",
      "quiet 3",
      "space web",
      "item a3",
      "host box",
    ]);
  });

  it("show their subagents when opened, and never when the switch is off", () => {
    const open = ui({ expanded: { a1: true } });
    expect(shape(workspaceRows(withAgents(), open)).slice(2, 5)).toEqual([
      "item Fix regional tax rounding [-]",
      "sub Audit billing tests",
      "sub Update API schema",
    ]);
    const off = shape(workspaceRows(withAgents({ overrides: { subs: false } }), open));
    expect(off[2]).toBe("item Fix regional tax rounding");
    expect(off).not.toContain("sub Audit billing tests");
  });

  it("keep a pinned one out of the fold, and say in Pinned that it needs the user", () => {
    const rows = shape(workspaceRows(withAgents({}, { pinned: ["a1", "a8"] }), ui()));
    expect(rows.slice(0, 3)).toEqual([
      "section Pinned 2",
      "pinned item Fix regional tax rounding needs-you (acme-api)",
      "pinned item a8 (acme-api)",
    ]);
    expect(rows).toContain("item a8");
    expect(rows).toContain("quiet 2");
  });

  it("are counted, without their subagents", () => {
    expect(agentCounts(withAgents())).toEqual({ agents: 5, waiting: 1 });
  });
});

describe("the Agents tab", () => {
  it("lists every agent by how it stands, each with its workspace", () => {
    expect(shape(agentRows(withAgents(), ui()))).toEqual([
      "section Needs you 1",
      "item Fix regional tax rounding [+] (acme-api)",
      "section Working 1",
      "item a3 (web)",
      "section Ready 2",
      "item a6 (acme-api)",
      "item a8 (acme-api)",
      "section Idle 1",
      "item a7 (acme-api)",
    ]);
  });

  it("folds a section, and puts Pinned first", () => {
    const rows = shape(agentRows(withAgents({}, { pinned: ["a7"] }), ui({ collapsed: { "st-done": true } })));
    expect(rows.slice(0, 2)).toEqual(["section Pinned 1", "pinned item a7 (acme-api)"]);
    expect(rows).toContain("section Ready 2 folded");
    expect(rows).not.toContain("item a6 (acme-api)");
  });

  it("colours the status sections", () => {
    const tones = agentRows(withAgents(), ui()).flatMap((row) => (row.type === "section" ? [row.tone] : []));
    expect(tones).toEqual(["wait", "work", "done", "idle"]);
  });
});

describe("the split layout", () => {
  it("names the workspaces above, the one in use picked, with what waits", () => {
    expect(shape(splitTopRows(withAgents(), ui()))).toEqual([
      "host This PC",
      "space acme-api waiting 1 picked",
      "space web",
      "host box",
    ]);
    expect(shape(splitTopRows(withAgents(), ui({ picked: "local:web" })))[2]).toBe("space web picked");
  });

  it("lists the picked workspace's sessions below, or every agent", () => {
    expect(shape(splitBottomRows(withAgents(), ui({ picked: "local:web" })))).toEqual(["item a3"]);
    expect(sessionsTitle(withAgents(), ui({ picked: "local:web" }))).toBe("web");
    const all = splitBottomRows(withAgents(), ui({ scope: "all" }));
    expect(shape(all)[0]).toBe("section Needs you 1");
    expect(sessionsTitle(withAgents(), ui({ scope: "all" }))).toBe("All agents");
  });

  it("marks the most urgent item of a picked workspace until another pane has the keyboard", () => {
    expect(mostUrgent(acme)?.key).toBe("a1");
    expect(mostUrgent(web)?.key).toBe("a3");
    expect(mostUrgent(space("empty", []))).toBeNull();
    const chosen = ui({ chosen: { item: "a1", focus: null } });
    expect(shape(splitBottomRows(withAgents(), chosen))[0]).toBe("item Fix regional tax rounding * [+]");
    const moved = withAgents({}, { focus: { pane: "pane-a3" } });
    expect(shape(splitBottomRows(moved, chosen))[0]).toBe("item Fix regional tax rounding [+]");
  });
});

describe("row heights and times", () => {
  it("gives each kind of row one height, a row with a second line enough for it", () => {
    const rows = workspaceRows(withAgents({}, { pinned: ["a1"] }), ui());
    const of = (density: Settings["density"]) => rows.map((row) => heightOf(row, density));
    expect(of("comfortable").slice(0, 4)).toEqual([34, 34, 40, 38]);
    expect(of("compact").slice(0, 4)).toEqual([34, 34, 40, 32]);
    expect(heightOf(rows[4]!, "compact")).toBe(28);
  });

  it("gives the new-workspace menu's rows the box's edges above the first and below the last", () => {
    const local = workspaceRows(withAgents(), ui({ menu: "local" })).filter((row) => row.type === "option");
    expect(local.map((row) => heightOf(row, "comfortable"))).toEqual([45, 51]);
    const alone = { type: "option", key: "o", host: local[0]!.host, option: "empty", first: true, last: true } as const;
    expect(heightOf(alone, "compact")).toBe(56);
  });

  it("says how long ago, shortly", () => {
    const now = 10 * 24 * 3_600_000;
    expect(ago(undefined, now)).toBeNull();
    expect(ago(now - 20_000, now)).toBe("now");
    expect(ago(now - 4 * 60_000, now)).toBe("4m");
    expect(ago(now - 2 * 3_600_000, now)).toBe("2h");
    expect(ago(now - 3 * 24 * 3_600_000, now)).toBe("3d");
  });
});

describe("a workspace's menu", () => {
  const space = (more: Partial<Space>): Space => ({
    key: "local:acme",
    name: "acme",
    letter: "A",
    tint: 0,
    open: true,
    current: false,
    items: [],
    ...more,
  });
  const ids = (one: Space) => spaceMenu(one).map((item) => ("separator" in item ? "-" : item.id));
  const label = (one: Space, at: number) => {
    const item = spaceMenu(one)[at];
    return item === undefined || "separator" in item ? undefined : item.label;
  };

  it("closes and deletes a workspace open beside the one that holds the windows", () => {
    expect(ids(space({}))).toEqual(["switch", "new", "rename", "colour", "close", "-", "delete"]);
    expect(label(space({}), 0)).toBe("Switch to");
  });

  it("offers no switch to the workspace in use, and opens a closed one", () => {
    expect(ids(space({ current: true }))).toEqual(["new", "rename", "colour", "close", "-", "delete"]);
    expect(ids(space({ open: false }))).toEqual(["switch", "new", "rename", "colour", "-", "delete"]);
    expect(label(space({ open: false }), 0)).toBe("Open");
  });

  it("never closes or deletes the workspace that holds the windows", () => {
    const holding = space({ holds: true, current: true });
    expect(ids(holding)).toEqual(["new", "rename", "colour", "-", "delete"]);
    expect(spaceMenu(holding).at(-1)).toMatchObject({ danger: true, disabled: true });
  });

  it("opens a terminal as its new tab, whether or not agents could open there", () => {
    expect(label(space({ current: true }), 0)).toBe("New terminal");
  });

  it("has nothing for a server's session", () => {
    expect(ids(space({ rex: { host: "devbox", session: "s1" } }))).toEqual([]);
  });
});
