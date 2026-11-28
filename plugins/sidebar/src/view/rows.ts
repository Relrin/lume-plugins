/**
 * The sidebar's rows, in the order they are drawn, from what the plugin's code keeps and
 * what this view has folded or opened. One flat list of typed rows, so that drawing them
 * is one loop.
 */

import { type Flags, flagsOf, type Host, type HostKind, type Item, type Snapshot, type Space } from "../shared.ts";

/** What this view keeps of its own: what is folded, opened and chosen. */
export interface Ui {
  /** Folded workspaces and sections, by key. */
  readonly collapsed: Readonly<Record<string, boolean>>;
  /** The host whose "new workspace" menu is open, if one is. */
  readonly menu: string | null;
  /** Workspaces whose quiet items are unfolded, by key. */
  readonly quiet: Readonly<Record<string, boolean>>;
}

export const EMPTY_UI: Ui = { collapsed: {}, menu: null, quiet: {} };

/** What a host's "new workspace" menu offers. */
export type OptionKind = "folder" | "empty";

export type Row =
  | { readonly type: "section"; readonly key: string; readonly label: string; readonly count: number; readonly collapsed: boolean }
  | { readonly type: "host"; readonly key: string; readonly host: Host; readonly menuOpen: boolean }
  | {
      readonly type: "option";
      readonly key: string;
      readonly host: Host;
      readonly option: OptionKind;
      readonly first: boolean;
      readonly last: boolean;
    }
  | { readonly type: "space"; readonly key: string; readonly host: Host; readonly space: Space; readonly collapsed: boolean }
  | {
      readonly type: "item";
      readonly key: string;
      readonly item: Item;
      readonly space: Space;
      readonly depth: number;
      readonly selected: boolean;
      readonly pinned: boolean;
      /** In the Pinned section, which shows the workspace below the title. */
      readonly inPinned: boolean;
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

/** Whether an item is one the quiet row never folds away. */
function loud(item: Item, selected: boolean, pinned: boolean): boolean {
  return item.state === "wait" || item.state === "work" || selected || pinned;
}

/** The items a workspace lists, as the settings have them. */
function listed(space: Space, terminals: boolean): readonly Item[] {
  return terminals ? space.items : space.items.filter((item) => item.type !== "term");
}

/** The rows of the Workspaces tab. */
export function workspaceRows(snapshot: Snapshot, ui: Ui): Row[] {
  const flags: Flags = flagsOf(snapshot.settings);
  const terminals = snapshot.settings.terminals;
  const pinned = new Set(snapshot.pinned);
  const focusPane = snapshot.focus?.pane;
  const rows: Row[] = [];
  const isSelected = (item: Item) => item.pane !== undefined && item.pane === focusPane;

  const pinnedItems: { item: Item; space: Space }[] = [];
  for (const host of snapshot.hosts) {
    for (const space of host.spaces) {
      for (const item of listed(space, terminals)) {
        if (pinned.has(item.key)) pinnedItems.push({ item, space });
      }
    }
  }
  if (pinnedItems.length > 0) {
    const collapsed = ui.collapsed["pinned"] === true;
    rows.push({ type: "section", key: "section:pinned", label: "Pinned", count: pinnedItems.length, collapsed });
    if (!collapsed) {
      for (const { item, space } of pinnedItems) {
        rows.push({
          type: "item",
          key: `pinned:${item.key}`,
          item,
          space,
          depth: 0,
          selected: isSelected(item),
          pinned: true,
          inPinned: true,
        });
      }
    }
  }

  for (const host of snapshot.hosts) {
    const menuOpen = ui.menu === host.id;
    rows.push({ type: "host", key: `host:${host.id}`, host, menuOpen });
    if (menuOpen) {
      const options = optionsOf(host.kind);
      options.forEach((option, at) => {
        rows.push({
          type: "option",
          key: `option:${host.id}:${option}`,
          host,
          option,
          first: at === 0,
          last: at === options.length - 1,
        });
      });
    }
    for (const space of host.spaces) {
      const collapsed = ui.collapsed[space.key] === true;
      rows.push({ type: "space", key: `space:${space.key}`, host, space, collapsed });
      if (collapsed) continue;
      const items = listed(space, terminals);
      const unfolded = ui.quiet[space.key] === true;
      let folded = 0;
      for (const item of items) {
        const selected = isSelected(item);
        const isPinned = pinned.has(item.key);
        if (flags.quiet && !unfolded && !loud(item, selected, isPinned)) {
          folded += 1;
          continue;
        }
        rows.push({
          type: "item",
          key: `item:${space.key}:${item.key}`,
          item,
          space,
          depth: 1,
          selected,
          pinned: isPinned,
          inPinned: false,
        });
      }
      const quietCount = items.filter((item) => !loud(item, isSelected(item), pinned.has(item.key))).length;
      if (flags.quiet && quietCount > 0 && (folded > 0 || unfolded)) {
        rows.push({
          type: "quiet",
          key: `quiet:${space.key}`,
          space,
          depth: 1,
          count: unfolded ? quietCount : folded,
          open: unfolded,
        });
      }
    }
  }
  return rows;
}

/** How many agents there are, and how many wait on the user. None, until agents are listed. */
export function agentCounts(snapshot: Snapshot): { agents: number; waiting: number } {
  let agents = 0;
  let waiting = 0;
  for (const host of snapshot.hosts) {
    for (const space of host.spaces) {
      for (const item of space.items) {
        const kind: string = item.type;
        if (kind === "term") continue;
        agents += 1;
        if (item.state === "wait") waiting += 1;
      }
    }
  }
  return { agents, waiting };
}
