/**
 * What the settings page's preview shows: the sidebar of the design, two machines with
 * their workspaces, agents in every state, a waiting agent's subagents, a worktree with
 * its pull request, git marks, the review's marks and a reviewer. And what the
 * preview's presses do to it: they change the sample, and nothing else.
 */

import type { Host, Item, ItemState, Review, Settings, Snapshot, Space, Sub } from "../../shared.ts";

const MINUTE = 60_000;

function agent(
  key: string,
  title: string,
  state: ItemState,
  minutes: number,
  now: number,
  more: Partial<Item> = {},
): Item {
  return {
    key,
    type: "agent",
    title,
    pane: `preview:${key}`,
    state,
    since: now - minutes * MINUTE,
    tile: "claude",
    kindLabel: "Claude Code",
    subs: [],
    ...more,
  };
}

const CODEX: Partial<Item> = { tile: "codex", kindLabel: "Codex" };
const LOCAL: Partial<Item> = { tile: "local", kindLabel: "Local model" };

function sub(key: string, title: string, state: ItemState, minutes: number, now: number): Sub {
  return { key, title, state, since: now - minutes * MINUTE };
}

function space(key: string, name: string, tint: number, more: Partial<Space>): Space {
  return {
    key,
    name,
    letter: name[0]?.toUpperCase() ?? "?",
    tint,
    open: true,
    current: false,
    items: [],
    trees: [],
    ...more,
  };
}

/** The design's sidebar, with times counted back from `now`. */
export function sampleHosts(now: number): Host[] {
  const acme = space("pc:acme", "acme-api", 0, {
    current: true,
    git: { branch: "main", dirty: 3, up: 1, down: 0 },
    items: [
      agent("a1", "Fix regional tax rounding", "wait", 2, now, {
        subs: [sub("a1s1", "Audit billing tests", "work", 1, now), sub("a1s2", "Update API schema", "done", 4, now)],
        reviewers: [
          {
            key: "rv1",
            title: "Review: tax.rs",
            tile: "codex",
            kindLabel: "Codex",
            state: "done",
            findings: 3,
            first: "src/billing/tax.rs",
            pane: "preview:rv1",
          },
        ],
      }),
      agent("a6", "Write rate-limit docs", "done", 52, now),
      agent("a8", "Bump serde to 1.0.220", "done", 60, now),
      agent("a7", "Refactor invoice totals", "idle", 180, now, CODEX),
    ],
    trees: [
      {
        key: "wt1",
        path: "/code/acme-api-rate-limits",
        branch: "rate-limits",
        pr: { number: 57, url: "https://example.invalid/57" },
        items: [agent("a2", "Add per-key rate limits", "work", 11, now, CODEX)],
      },
    ],
  });
  const web = space("pc:web", "web", 1, {
    git: { branch: "checkout-v2", dirty: 0, up: 2, down: 0, pr: { number: 128, url: "https://example.invalid/128" } },
    items: [agent("a3", "Checkout redesign", "work", 6, now)],
  });
  const infra = space("devbox:infra", "infra", 2, {
    rex: { host: "devbox", session: "infra" },
    git: { branch: "main", dirty: 0, up: 0, down: 1 },
    items: [agent("a4", "Draft terraform plan notes", "done", 38, now, LOCAL)],
  });
  const ml = space("devbox:ml", "ml-train", 3, {
    rex: { host: "devbox", session: "ml" },
    git: { branch: "evals", dirty: 5, up: 0, down: 0, pr: { number: 204, url: "https://example.invalid/204" } },
    items: [agent("a5", "Summarize eval results", "idle", 120, now)],
  });
  return [
    { id: "pc", kind: "local", label: "This PC", meta: "local", state: "up", adds: true, spaces: [acme, web] },
    { id: "devbox", kind: "rex", label: "devbox-01", meta: "Rex · 12 ms", state: "up", adds: true, spaces: [infra, ml] },
  ];
}

/** The review's marks the sample shows: one session ready for review, one reviewed. */
export const SAMPLE_REVIEW: Review = {
  open: false,
  filter: null,
  sessions: { a6: { files: 1, open: 1 }, a8: { files: 2, open: 0 } },
};

/** The preview's snapshot: the sample, drawn with the settings as the page has them. */
export function sampleSnapshot(hosts: readonly Host[], focus: string | null, pinned: readonly string[], settings: Settings): Snapshot {
  return {
    revision: 1,
    hosts,
    focus: focus === null ? null : { pane: focus },
    pinned,
    colours: {},
    settings,
    agents: "on",
    git: "on",
    review: SAMPLE_REVIEW,
  };
}

/** The tints a new workspace goes through, as the design has them. */
const NEW_TINTS = [2, 0, 1, 3, 4];

/** A name none of `taken` has: `{base}`, then `{base}-2`, `-3`… */
function freeName(base: string, taken: readonly string[]): string {
  if (!taken.includes(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.includes(`${base}-${n}`)) return `${base}-${n}`;
}

/** The sample with a new workspace on a machine, named for how it was made. */
export function withWorkspace(hosts: readonly Host[], host: string, base: string): Host[] {
  const taken = hosts.flatMap((one) => one.spaces.map((space) => space.name));
  const count = hosts.reduce((sum, one) => sum + one.spaces.length, 0);
  return hosts.map((one) => {
    if (one.id !== host) return one;
    const name = freeName(base, taken);
    const made = space(`${one.id}:${name}`, name, NEW_TINTS[count % NEW_TINTS.length] ?? 4, {
      git: { branch: "main", dirty: 0, up: 0, down: 0 },
    });
    return { ...one, spaces: [...one.spaces, made] };
  });
}

/** The sample with a new session at the top of a workspace. */
export function withSession(hosts: readonly Host[], name: string, now: number): Host[] {
  const titles = hosts.flatMap((one) => one.spaces.flatMap((space) => space.items.map((item) => item.title)));
  const title = freeName("New session", titles).replace(/-(\d+)$/, " $1");
  const count = hosts.reduce((sum, one) => sum + one.spaces.reduce((n, space) => n + space.items.length, 0), 0);
  return hosts.map((one) => ({
    ...one,
    spaces: one.spaces.map((space) =>
      space.name === name ? { ...space, items: [agent(`new${count}`, title, "idle", 0, now), ...space.items] } : space,
    ),
  }));
}
