/**
 * The sidebar's rows, in the order they are drawn, from what the plugin's code keeps and
 * what this view has folded or opened. One flat list of typed rows, so that drawing them
 * is one loop; each kind of row is one height, so that only those in sight are drawn.
 */

import {
  type Flags,
  flagsOf,
  type Host,
  type HostKind,
  type Item,
  type ItemState,
  type Settings,
  type Snapshot,
  type Space,
  STATES,
  type Sub,
} from "../shared.ts";

/** What this view keeps of its own: what is folded, opened and chosen. */
export interface Ui {
  /** Folded workspaces and sections, by key. */
  readonly collapsed: Readonly<Record<string, boolean>>;
  /** The host whose "new workspace" menu is open, if one is. */
  readonly menu: string | null;
  /** Workspaces whose quiet items are unfolded, by key. */
  readonly quiet: Readonly<Record<string, boolean>>;
  /** Agents whose subagents are shown, by key. */
  readonly expanded: Readonly<Record<string, boolean>>;
  /** In the split layout: the workspace whose sessions are listed below, by key. */
  readonly picked: string | null;
  /** In the split layout: that workspace's sessions, or every agent. */
  readonly scope: "space" | "all";
  /**
   * The item marked as chosen when a workspace was picked, with the pane that had the
   * keyboard then. Once another pane has it, the row of that pane is the chosen one again.
   */
  readonly chosen: { readonly item: string; readonly focus: string | null } | null;
}

export const EMPTY_UI: Ui = {
  collapsed: {},
  menu: null,
  quiet: {},
  expanded: {},
  picked: null,
  scope: "space",
  chosen: null,
};

/** What a host's "new workspace" menu offers. */
export type OptionKind = "folder" | "empty";

/** How the status sections are named, in the order they are listed. */
export const SECTION_LABELS: Readonly<Record<ItemState, string>> = {
  wait: "Needs you",
  work: "Working",
  done: "Done",
  idle: "Idle",
};

export type ItemRow = {
  readonly type: "item";
  readonly key: string;
  readonly item: Item;
  readonly space: Space;
  readonly depth: number;
  readonly selected: boolean;
  readonly pinned: boolean;
  /** What is said under the title: the workspace, or the machine. */
  readonly sub?: string;
  /** In the Pinned section, an agent that waits says so. */
  readonly needsYou: boolean;
  /** Whether its subagents are shown; null where it has none to show. */
  readonly subsOpen: boolean | null;
  readonly time: boolean;
};

export type Row =
  | {
      readonly type: "section";
      readonly key: string;
      /** What folds it, in the view's own keeping. */
      readonly fold: string;
      readonly label: string;
      readonly count: number;
      readonly collapsed: boolean;
      /** A status section is coloured as its status. */
      readonly tone?: ItemState;
    }
  | { readonly type: "host"; readonly key: string; readonly host: Host; readonly menuOpen: boolean }
  | {
      readonly type: "option";
      readonly key: string;
      readonly host: Host;
      readonly option: OptionKind;
      readonly first: boolean;
      readonly last: boolean;
    }
  | {
      readonly type: "space";
      readonly key: string;
      readonly host: Host;
      readonly space: Space;
      readonly collapsed: boolean;
      /** How many of its agents wait on the user, and whether its row says so. */
      readonly waiting: number;
      readonly chip: boolean;
      /** In the split layout: a press picks it, and it has no fold. */
      readonly split: boolean;
      readonly picked: boolean;
    }
  | ItemRow
  | {
      readonly type: "sub";
      readonly key: string;
      readonly sub: Sub;
      readonly parent: Item;
      readonly depth: number;
      readonly time: boolean;
    }
  | {
      readonly type: "quiet";
      readonly key: string;
      readonly space: Space;
      readonly depth: number;
      readonly count: number;
      readonly open: boolean;
    };

/** The options of a host's menu: a folder only on this machine, whose dialog opens there. */
export function optionsOf(kind: HostKind): OptionKind[] {
  if (kind === "local") return ["folder", "empty"];
  if (kind === "rex") return ["empty"];
  return [];
}

/** The rows' heights: a kind of row is one height, at each density. */
export function heightOf(row: Row, density: Settings["density"]): number {
  const h = density === "comfortable" ? 34 : 28;
  switch (row.type) {
    case "section":
      return 34;
    case "host":
      return 40;
    case "option":
      return 42;
    case "space":
      return h + 4;
    case "item":
      return row.sub === undefined ? h : Math.max(h, 34);
    case "sub":
    case "quiet":
      return h;
  }
}

/** Whether an item is one the quiet row never folds away. */
function loud(item: Item, selected: boolean, pinned: boolean): boolean {
  return item.state === "wait" || item.state === "work" || selected || pinned;
}

/** The items a workspace lists, as the settings have them. */
function listed(space: Space, terminals: boolean): readonly Item[] {
  return terminals ? space.items : space.items.filter((item) => item.type !== "term");
}

/** What every list of rows is made with. */
interface Making {
  readonly flags: Flags;
  readonly terminals: boolean;
  readonly pinned: ReadonlySet<string>;
  readonly ui: Ui;
  isSelected(item: Item): boolean;
}

function making(snapshot: Snapshot, ui: Ui): Making {
  const focusPane = snapshot.focus?.pane ?? null;
  const chosen = ui.chosen !== null && ui.chosen.focus === focusPane ? ui.chosen.item : null;
  return {
    flags: flagsOf(snapshot.settings),
    terminals: snapshot.settings.terminals,
    pinned: new Set(snapshot.pinned),
    ui,
    isSelected: (item) =>
      chosen !== null ? item.key === chosen : item.pane !== undefined && item.pane === focusPane,
  };
}

/** An item's row, and its subagents' while they are shown. */
function pushItem(
  rows: Row[],
  made: Making,
  item: Item,
  space: Space,
  depth: number,
  key: string,
  how: { sub?: string; inPinned?: boolean } = {},
): void {
  const hasSubs = made.flags.subs && !how.inPinned && item.subs.length > 0;
  const open = hasSubs && made.ui.expanded[item.key] === true;
  const sub = how.sub ?? item.sub;
  rows.push({
    type: "item",
    key,
    item,
    space,
    depth,
    selected: made.isSelected(item),
    pinned: made.pinned.has(item.key),
    ...(sub === undefined ? {} : { sub }),
    needsYou: how.inPinned === true && item.state === "wait",
    subsOpen: hasSubs ? open : null,
    time: made.flags.time,
  });
  if (!open) return;
  for (const one of item.subs) {
    rows.push({ type: "sub", key: `${key}/${one.key}`, sub: one, parent: item, depth: depth + 1, time: made.flags.time });
  }
}

/** Every item there is, with its workspace. */
function everyItem(snapshot: Snapshot, terminals: boolean): { item: Item; space: Space }[] {
  const all: { item: Item; space: Space }[] = [];
  for (const host of snapshot.hosts) {
    for (const space of host.spaces) {
      for (const item of listed(space, terminals)) all.push({ item, space });
    }
  }
  return all;
}

/** The Pinned section, where anything is pinned. */
function pushPinned(rows: Row[], made: Making, snapshot: Snapshot, only?: (item: Item) => boolean): void {
  const pinnedItems = everyItem(snapshot, made.terminals).filter(
    ({ item }) => made.pinned.has(item.key) && (only === undefined || only(item)),
  );
  if (pinnedItems.length === 0) return;
  const collapsed = made.ui.collapsed["pinned"] === true;
  rows.push({ type: "section", key: "section:pinned", fold: "pinned", label: "Pinned", count: pinnedItems.length, collapsed });
  if (collapsed) return;
  for (const { item, space } of pinnedItems) {
    pushItem(rows, made, item, space, 0, `pinned:${item.key}`, { sub: space.name, inPinned: true });
  }
}

/** How many of a workspace's agents wait on the user. */
export function waitingIn(space: Space): number {
  return space.items.filter((item) => item.type === "agent" && item.state === "wait").length;
}

/**
 * Whether a workspace's row shows how many of its agents wait: always in the split
 * layout, and otherwise while the row shows no git status, which would crowd it.
 */
function chipShown(waiting: number, split: boolean, flags: Flags, gitDrawn: boolean): boolean {
  return waiting > 0 && (split || !gitDrawn || (!flags.git && !flags.pr));
}

function spaceRow(made: Making, host: Host, space: Space, split: boolean, picked: string | null, gitDrawn: boolean): Row {
  const waiting = waitingIn(space);
  return {
    type: "space",
    key: `space:${space.key}`,
    host,
    space,
    collapsed: !split && made.ui.collapsed[space.key] === true,
    waiting,
    chip: chipShown(waiting, split, made.flags, gitDrawn),
    split,
    picked: split && picked === space.key,
  };
}

function pushHost(rows: Row[], made: Making, host: Host): void {
  const menuOpen = made.ui.menu === host.id;
  rows.push({ type: "host", key: `host:${host.id}`, host, menuOpen });
  if (!menuOpen) return;
  const options = optionsOf(host.kind);
  options.forEach((option, at) => {
    rows.push({ type: "option", key: `option:${host.id}:${option}`, host, option, first: at === 0, last: at === options.length - 1 });
  });
}

/** A workspace's items as the Workspaces tab lists them: with the quiet ones folded. */
function pushSpaceBody(rows: Row[], made: Making, space: Space, depth: number): void {
  const items = listed(space, made.terminals);
  const unfolded = made.ui.quiet[space.key] === true;
  let folded = 0;
  for (const item of items) {
    if (made.flags.quiet && !unfolded && !loud(item, made.isSelected(item), made.pinned.has(item.key))) {
      folded += 1;
      continue;
    }
    pushItem(rows, made, item, space, depth, `item:${space.key}:${item.key}`);
  }
  const quietCount = items.filter((item) => !loud(item, made.isSelected(item), made.pinned.has(item.key))).length;
  if (made.flags.quiet && quietCount > 0 && (folded > 0 || unfolded)) {
    rows.push({
      type: "quiet",
      key: `quiet:${space.key}`,
      space,
      depth,
      count: unfolded ? quietCount : folded,
      open: unfolded,
    });
  }
}

/** The rows of the Workspaces tab. `gitDrawn` says whether git status is there to show. */
export function workspaceRows(snapshot: Snapshot, ui: Ui, gitDrawn = false): Row[] {
  const made = making(snapshot, ui);
  const rows: Row[] = [];
  pushPinned(rows, made, snapshot);
  for (const host of snapshot.hosts) {
    pushHost(rows, made, host);
    for (const space of host.spaces) {
      const row = spaceRow(made, host, space, false, null, gitDrawn);
      rows.push(row);
      if (row.type === "space" && row.collapsed) continue;
      pushSpaceBody(rows, made, space, 1);
    }
  }
  return rows;
}

/** The status sections: every agent by how it stands, each with its workspace below its title. */
function pushSections(rows: Row[], made: Making, snapshot: Snapshot): void {
  const agents = everyItem(snapshot, false).filter(({ item }) => item.type === "agent");
  for (const state of STATES) {
    const these = agents
      .filter(({ item }) => item.state === state)
      .sort((a, b) => (b.item.since ?? 0) - (a.item.since ?? 0));
    if (these.length === 0) continue;
    const fold = `st-${state}`;
    const collapsed = made.ui.collapsed[fold] === true;
    rows.push({ type: "section", key: `section:${fold}`, fold, label: SECTION_LABELS[state], count: these.length, collapsed, tone: state });
    if (collapsed) continue;
    for (const { item, space } of these) pushItem(rows, made, item, space, 0, `${fold}:${item.key}`, { sub: space.name });
  }
}

/** The rows of the Agents tab: Pinned, then the agents by how they stand. */
export function agentRows(snapshot: Snapshot, ui: Ui): Row[] {
  const made = making(snapshot, ui);
  const rows: Row[] = [];
  pushPinned(rows, made, snapshot, (item) => item.type === "agent");
  pushSections(rows, made, snapshot);
  return rows;
}

/** The workspace the split layout lists the sessions of: the one picked, or the one in use. */
export function pickedSpace(snapshot: Snapshot, ui: Ui): Space | null {
  const spaces = snapshot.hosts.flatMap((host) => host.spaces);
  return spaces.find((space) => space.key === ui.picked) ?? spaces.find((space) => space.current) ?? spaces[0] ?? null;
}

/** The item of a workspace that most needs looking at: waiting, then working, done, idle. */
export function mostUrgent(space: Space): Item | null {
  let best: Item | null = null;
  for (const item of space.items) {
    if (best === null || STATES.indexOf(item.state) < STATES.indexOf(best.state)) best = item;
  }
  return best;
}

/** The top of the split layout: the machines and their workspaces' names. */
export function splitTopRows(snapshot: Snapshot, ui: Ui): Row[] {
  const made = making(snapshot, ui);
  const picked = pickedSpace(snapshot, ui)?.key ?? null;
  const rows: Row[] = [];
  for (const host of snapshot.hosts) {
    pushHost(rows, made, host);
    for (const space of host.spaces) rows.push(spaceRow(made, host, space, true, picked, false));
  }
  return rows;
}

/** The bottom of the split layout: the picked workspace's sessions, or every agent by how it stands. */
export function splitBottomRows(snapshot: Snapshot, ui: Ui): Row[] {
  const made = making(snapshot, ui);
  const rows: Row[] = [];
  if (ui.scope === "all") {
    pushSections(rows, made, snapshot);
    return rows;
  }
  const space = pickedSpace(snapshot, ui);
  if (space !== null) pushSpaceBody(rows, made, space, 0);
  return rows;
}

/** What the split layout's lower list is called. */
export function sessionsTitle(snapshot: Snapshot, ui: Ui): string {
  if (ui.scope === "all") return "All agents";
  return pickedSpace(snapshot, ui)?.name ?? "Sessions";
}

/** How many agents there are, and how many wait on the user. Subagents are not counted. */
export function agentCounts(snapshot: Snapshot): { agents: number; waiting: number } {
  let agents = 0;
  let waiting = 0;
  for (const host of snapshot.hosts) {
    for (const space of host.spaces) {
      for (const item of space.items) {
        if (item.type !== "agent") continue;
        agents += 1;
        if (item.state === "wait") waiting += 1;
      }
    }
  }
  return { agents, waiting };
}

/** How long ago a time was, as a row says it: "now", "4m", "2h", "3d". */
export function ago(since: number | undefined, now: number): string | null {
  if (since === undefined || since <= 0) return null;
  const minutes = Math.floor(Math.max(0, now - since) / 60_000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}
