import { describe, expect, it } from "vitest";

import { DEFAULT_SETTINGS, type Host, type Settings, type Snapshot, type Space } from "../src/shared.ts";
import { EMPTY_UI, optionsOf, type Row, type Ui, workspaceRows } from "../src/view/rows.ts";

function space(name: string, items: number, open = true): Space {
  return {
    key: `local:${name}`,
    name,
    letter: name[0]!.toUpperCase(),
    tint: 0,
    open,
    current: false,
    items: Array.from({ length: items }, (_, at) => ({
      key: `${name}-${at}`,
      type: "term" as const,
      title: `${name} ${at}`,
      pane: `${name}-p${at}`,
      state: "idle" as const,
    })),
  };
}

const pc: Host = { id: "local", kind: "local", label: "This PC", meta: "local", adds: true, spaces: [space("acme", 3), space("web", 1)] };
const box: Host = { id: "rex:box", kind: "rex", label: "box", meta: "Rex · 4 ms", adds: true, spaces: [] };

function snapshot(settings: Partial<Settings> = {}, change: Partial<Snapshot> = {}): Snapshot {
  return {
    revision: 1,
    hosts: [pc, box],
    focus: null,
    pinned: [],
    settings: { ...DEFAULT_SETTINGS, terminals: true, ...settings },
    ...change,
  };
}

function shape(rows: Row[]): string[] {
  return rows.map((row) => {
    switch (row.type) {
      case "section":
        return `section ${row.label} ${row.count}`;
      case "host":
        return `host ${row.host.label}`;
      case "option":
        return `option ${row.option}`;
      case "space":
        return `space ${row.space.name}`;
      case "item":
        return `${row.inPinned ? "pinned " : ""}item ${row.item.title}${row.selected ? " *" : ""}`;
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
    expect(shape(rows).slice(0, 4)).toEqual(["section Pinned 1", "pinned item acme 2", "host This PC", "space acme"]);
    expect(shape(rows)).toContain("item acme 2");
    const folded = workspaceRows(snapshot({}, { pinned: ["acme-2"] }), ui({ collapsed: { pinned: true } }));
    expect(shape(folded)[1]).toBe("host This PC");
  });

  it("opens a machine's menu with what can be done there", () => {
    expect(optionsOf("local")).toEqual(["folder", "empty"]);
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
