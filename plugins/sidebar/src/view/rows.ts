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
  type ReviewerItem,
  type Settings,
  type Snapshot,
  type Space,
  STATES,
  type Sub,
  subKey,
  type Tree,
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
  done: "Ready",
  idle: "Idle",
};

/**
 * How a session's row stands in the review: done with changes still to look at, or with
 * all of them looked at; and whether the review is filtered to it.
 */
export interface Reviewed {
  readonly mark: "ready" | "reviewed" | null;
  readonly picked: boolean;
  /** The key the review knows it by. */
  readonly key: string;
}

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
  /** Where the review has the session's changes: a press then filters the review to it. */
  readonly review?: Reviewed;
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
      /** What of git its row shows: the branch, the counts, the pull request. */
      readonly branch: boolean;
      readonly git: boolean;
      readonly pr: boolean;
    }
  | ItemRow
  | {
      readonly type: "sub";
      readonly key: string;
      readonly sub: Sub;
      readonly parent: Item;
      readonly depth: number;
      readonly time: boolean;
      readonly review?: Reviewed;
    }
  | {
      /** An agent asked to review some files, under what it reviews. */
      readonly type: "reviewer";
      readonly key: string;
      readonly reviewer: ReviewerItem;
      readonly depth: number;
    }
  | {
      /** A worktree of the workspace's repository, with its items below it. */
      readonly type: "branch";
      readonly key: string;
      readonly space: Space;
      readonly tree: Tree;
      readonly depth: number;
      readonly pr: boolean;
    }
  | {
      readonly type: "quiet";
      readonly key: string;
      readonly space: Space;
      readonly depth: number;
      readonly count: number;
      readonly open: boolean;
    };

/**
 * The options of a host's menu: a folder on this machine or in a distribution of WSL, whose
 * dialog opens there.
 */
export function optionsOf(kind: HostKind): OptionKind[] {
  if (kind === "local" || kind === "wsl") return ["folder", "empty"];
  if (kind === "rex") return ["empty"];
  return [];
}

/** What a workspace's menu can do. */
export type SpaceAction = "switch" | "new" | "rename" | "colour" | "close" | "delete";

/** An entry of a workspace's menu, or the line that sets deleting it apart. */
export type SpaceMenuItem =
  | {
      readonly id: SpaceAction;
      readonly label: string;
      /** A row of colour swatches beside the label, rather than an item to choose. */
      readonly swatches?: boolean;
      readonly danger?: boolean;
      readonly disabled?: boolean;
      /** Why it cannot be chosen, where it cannot. */
      readonly hint?: string;
    }
  | { readonly separator: true };

/**
 * The menu of one of this machine's workspaces. A server's sessions have none: they are the
 * server's to rename and end. The workspace whose file holds the windows is closed with them, so
 * it is neither closed nor deleted from here. Its new tab is a terminal, as the "+" opens
 * by itself; the agents are offered under the "+".
 */
export function spaceMenu(space: Space): SpaceMenuItem[] {
  if (space.rex !== undefined) return [];
  const items: SpaceMenuItem[] = [];
  if (!space.current) items.push({ id: "switch", label: space.open ? "Switch to" : "Open" });
  items.push({ id: "new", label: "New terminal" });
  items.push({ id: "rename", label: "Rename" });
  items.push({ id: "colour", label: "Color", swatches: true });
  if (space.open && space.holds !== true) items.push({ id: "close", label: "Close" });
  items.push({ separator: true });
  items.push(
    space.holds === true
      ? { id: "delete", label: "Delete…", danger: true, disabled: true, hint: "Holds the windows" }
      : { id: "delete", label: "Delete…", danger: true },
  );
  return items;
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
      // A row of the menu, with the box's edge and padding above the first and below the
      // last, and the space under the box.
      return 40 + (row.first ? 5 : 0) + (row.last ? 11 : 0);
    case "space":
      return h + 4;
    case "item":
      return row.sub === undefined ? h : Math.max(h, 34);
    case "reviewer":
      return 30;
    case "sub":
    case "branch":
    case "quiet":
      return h;
  }
}

/** Whether an item is one the quiet row never folds away. */
function loud(item: Item, selected: boolean, pinned: boolean): boolean {
  return item.state === "wait" || item.state === "work" || selected || pinned;
}

/** Every item of a workspace: its own, then those of each of its worktrees. */
export function itemsOf(space: Space): readonly Item[] {
  const trees = space.trees ?? [];
  return trees.length === 0 ? space.items : [...space.items, ...trees.flatMap((tree) => tree.items)];
}

/** Which of some items a workspace lists, as the settings have them. */
function shown(items: readonly Item[], terminals: boolean): readonly Item[] {
  return terminals ? items : items.filter((item) => item.type !== "term");
}

/** The items a workspace lists, its worktrees' among them. */
function listed(space: Space, terminals: boolean): readonly Item[] {
  return shown(itemsOf(space), terminals);
}

/** What every list of rows is made with. */
interface Making {
  readonly flags: Flags;
  /** Whether git status is there to show. */
  readonly git: boolean;
  readonly terminals: boolean;
  readonly pinned: ReadonlySet<string>;
  readonly ui: Ui;
  /** How the review by session stands, where rows are decorated with it. */
  readonly review: Snapshot["review"];
  isSelected(item: Item): boolean;
}

function making(snapshot: Snapshot, ui: Ui): Making {
  const focusPane = snapshot.focus?.pane ?? null;
  const chosen = ui.chosen !== null && ui.chosen.focus === focusPane ? ui.chosen.item : null;
  return {
    flags: flagsOf(snapshot.settings),
    git: snapshot.git === "on",
    terminals: snapshot.settings.terminals,
    pinned: new Set(snapshot.pinned),
    ui,
    review: snapshot.review ?? null,
    isSelected: (item) =>
      chosen !== null ? item.key === chosen : item.pane !== undefined && item.pane === focusPane,
  };
}

/**
 * How a row stands in the review, where it is one the review decorates: an agent's or a
 * subagent's with changes the review knows of. `decorate` says the list decorates rows.
 */
function reviewOf(made: Making, key: string, state: ItemState, decorate: boolean): Reviewed | undefined {
  const review = made.review;
  if (!decorate || review === null || review === undefined) return undefined;
  const found = review.sessions[key];
  if (found === undefined || found.files === 0) return undefined;
  const finished = state === "done" || state === "idle";
  return {
    key,
    mark: !finished ? null : found.open > 0 ? "ready" : "reviewed",
    picked: review.open && review.filter === key,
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
  how: { sub?: string; inPinned?: boolean; decorate?: boolean } = {},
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
    ...optional("review", item.type === "agent" ? reviewOf(made, item.key, item.state, how.decorate === true) : undefined),
  });
  // Who reviews its changes comes right under it, before what it started.
  pushReviewers(rows, item.reviewers, depth, key, how.decorate === true);
  for (const one of open ? item.subs : []) {
    rows.push({
      type: "sub",
      key: `${key}/${one.key}`,
      sub: one,
      parent: item,
      depth: depth + 1,
      time: made.flags.time,
      ...optional("review", reviewOf(made, subKey(item.key, one.key), one.state, how.decorate === true)),
    });
  }
}

/** The reviewers of an item's or a workspace's changes, where rows are decorated. */
function pushReviewers(
  rows: Row[],
  reviewers: readonly ReviewerItem[] | undefined,
  depth: number,
  key: string,
  decorate: boolean,
): void {
  if (!decorate) return;
  for (const reviewer of reviewers ?? []) {
    rows.push({ type: "reviewer", key: `${key}/review:${reviewer.key}`, reviewer, depth });
  }
}

/** A field of a row only where it has a value. */
function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined ? {} : ({ [key]: value } as Record<K, V>);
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
function pushPinned(
  rows: Row[],
  made: Making,
  snapshot: Snapshot,
  only?: (item: Item) => boolean,
  decorate = false,
): void {
  const pinnedItems = everyItem(snapshot, made.terminals).filter(
    ({ item }) => made.pinned.has(item.key) && (only === undefined || only(item)),
  );
  if (pinnedItems.length === 0) return;
  const collapsed = made.ui.collapsed["pinned"] === true;
  rows.push({ type: "section", key: "section:pinned", fold: "pinned", label: "Pinned", count: pinnedItems.length, collapsed });
  if (collapsed) return;
  for (const { item, space } of pinnedItems) {
    pushItem(rows, made, item, space, 0, `pinned:${item.key}`, { sub: space.name, inPinned: true, decorate });
  }
}

/** How many of a workspace's agents wait on the user. */
export function waitingIn(space: Space): number {
  return itemsOf(space).filter((item) => item.type === "agent" && item.state === "wait").length;
}

/**
 * Whether a workspace's row shows how many of its agents wait: always in the split
 * layout, and otherwise while the row shows no git status, which would crowd it.
 */
function chipShown(waiting: number, split: boolean, flags: Flags, gitDrawn: boolean): boolean {
  return waiting > 0 && (split || !gitDrawn || (!flags.git && !flags.pr));
}

function spaceRow(made: Making, host: Host, space: Space, split: boolean, picked: string | null): Row {
  const waiting = waitingIn(space);
  const git = space.git;
  const gitDrawn = made.git && git !== undefined;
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
    branch: gitDrawn && made.flags.branch && git.branch !== null,
    git: gitDrawn && made.flags.git,
    pr: gitDrawn && made.flags.pr && git.pr !== undefined,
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

/**
 * A workspace's items as the Workspaces tab lists them: its own, then a row for each
 * worktree with that worktree's below it, where branches are shown, and the quiet ones
 * folded into one row at the end.
 */
function pushSpaceBody(rows: Row[], made: Making, space: Space, depth: number, decorate = false): void {
  const unfolded = made.ui.quiet[space.key] === true;
  const isLoud = (item: Item) => loud(item, made.isSelected(item), made.pinned.has(item.key));
  let folded = 0;
  let quietCount = 0;
  const pushAll = (items: readonly Item[], at: number) => {
    for (const item of items) {
      if (!isLoud(item)) quietCount += 1;
      if (made.flags.quiet && !unfolded && !isLoud(item)) {
        folded += 1;
        continue;
      }
      pushItem(rows, made, item, space, at, `item:${space.key}:${item.key}`, { decorate: decorate && at > 0 });
    }
  };
  const trees = made.git && made.flags.branch ? (space.trees ?? []) : [];
  if (trees.length === 0) {
    pushAll(listed(space, made.terminals), depth);
  } else {
    pushAll(shown(space.items, made.terminals), depth);
    for (const tree of trees) {
      rows.push({
        type: "branch",
        key: `branch:${space.key}:${tree.key}`,
        space,
        tree,
        depth,
        pr: made.flags.pr && tree.pr !== undefined,
      });
      pushAll(shown(tree.items, made.terminals), depth + 1);
    }
  }
  pushReviewers(rows, space.reviewers, depth, `space:${space.key}`, decorate);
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

/** The rows of the Workspaces tab. */
export function workspaceRows(snapshot: Snapshot, ui: Ui): Row[] {
  const made = making(snapshot, ui);
  const rows: Row[] = [];
  pushPinned(rows, made, snapshot);
  for (const host of snapshot.hosts) {
    pushHost(rows, made, host);
    for (const space of host.spaces) {
      const row = spaceRow(made, host, space, false, null);
      rows.push(row);
      if (row.type === "space" && row.collapsed) continue;
      pushSpaceBody(rows, made, space, 1, true);
    }
  }
  return rows;
}

/** The status sections: every agent by how it stands, each with its workspace below its title. */
function pushSections(rows: Row[], made: Making, snapshot: Snapshot, decorate = false): void {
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
    for (const { item, space } of these) {
      pushItem(rows, made, item, space, 0, `${fold}:${item.key}`, { sub: space.name, decorate });
    }
  }
}

/** The rows of the Agents tab: Pinned, then the agents by how they stand. */
export function agentRows(snapshot: Snapshot, ui: Ui): Row[] {
  const made = making(snapshot, ui);
  const rows: Row[] = [];
  pushPinned(rows, made, snapshot, (item) => item.type === "agent", true);
  pushSections(rows, made, snapshot, true);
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
  for (const item of itemsOf(space)) {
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
    for (const space of host.spaces) rows.push(spaceRow(made, host, space, true, picked));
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
      for (const item of itemsOf(space)) {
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
