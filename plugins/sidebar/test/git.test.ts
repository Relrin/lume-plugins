// Git in the sidebar: each workspace's repository, its worktrees with what runs in them,
// and what of it the rows show at each detail.
import { describe, expect, it } from "vitest";

import { build, type GitIn, type HostIn, inside, placesOf, pullsOf, type RepoIn, type Told } from "../src/model.ts";
import { DEFAULT_SETTINGS, type Detail, type Snapshot } from "../src/shared.ts";
import { EMPTY_UI, heightOf, type Row, workspaceRows } from "../src/view/rows.ts";

const local: HostIn = { id: "local", kind: "local", label: "This PC", state: "connected" };

const repo: RepoIn = {
  place: { root: "C:\\code\\acme" },
  root: "C:/code/acme",
  branch: "main",
  ahead: 1,
  behind: 0,
  dirty: 3,
  worktrees: [
    { path: "C:/code/acme", branch: "main", main: true },
    { path: "C:/code/acme-limits", branch: "rate-limits", main: false },
  ],
};

const git: GitIn = {
  repos: [repo],
  pulls: [{ place: { root: "C:/code/acme" }, branch: "rate-limits", number: 57, url: "https://github.com/o/r/pull/57" }],
};

function told(change: Partial<Told> = {}): Told {
  return {
    hosts: [local],
    workspaces: [
      { name: "acme", open: true, holds: true, current: true, root: "C:\\code\\acme" },
      { name: "notes", open: false, holds: false, current: false, root: "C:\\notes" },
    ],
    sessions: [
      { session: "1", program: "zsh", exited: false, pane: "p1", workspace: "acme", cwd: "C:\\code\\acme\\src" },
      { session: "2", program: "zsh", exited: false, pane: "p2", workspace: "acme", cwd: "c:\\Code\\Acme-Limits\\api" },
    ],
    focus: null,
    panes: [],
    agents: [
      {
        key: "c1",
        pane: "chat",
        kind: "chat",
        agent: "codex",
        label: "Codex",
        title: "Add per-key rate limits",
        state: "work",
        since: 5,
        cwd: "C:/code/acme-limits",
      },
    ],
    git,
    ...change,
  };
}

function snapshot(detail: Detail, from: Told = told()): Snapshot {
  return {
    revision: 1,
    hosts: build({ ...from, panes: [{ pane: "chat", workspace: "acme" }] }),
    focus: null,
    pinned: [],
    colours: {},
    settings: { ...DEFAULT_SETTINGS, detail, terminals: true },
    agents: "on",
    git: from.git === null ? "missing" : "on",
  };
}

function shape(rows: Row[]): string[] {
  return rows.map((row) => {
    switch (row.type) {
      case "space":
        return `space ${row.space.name}${row.branch ? " branch" : ""}${row.git ? " git" : ""}${row.pr ? " pr" : ""}${row.chip ? " chip" : ""}`;
      case "branch":
        return `${"  ".repeat(row.depth)}branch ${row.tree.branch}${row.pr ? ` #${row.tree.pr?.number}` : ""}`;
      case "item":
        return `${"  ".repeat(row.depth)}item ${row.item.key}`;
      default:
        return row.type;
    }
  });
}

describe("paths", () => {
  it("are compared with either slash, and a drive in either case", () => {
    expect(inside("c:\\Code\\acme\\src", "C:/code/acme")).toBe(true);
    expect(inside("C:/code/acme", "C:/code/acme/")).toBe(true);
    expect(inside("C:/code/acme-limits", "C:/code/acme")).toBe(false);
    expect(inside("/home/Me/x", "/home/me")).toBe(false);
  });
});

describe("what git is asked", () => {
  it("is each open workspace's folder, once", () => {
    expect(placesOf(told())).toEqual([{ root: "C:\\code\\acme" }]);
  });

  it("is a server's shown session's folder too", () => {
    const rex: HostIn = { id: "rex:box", kind: "rex", label: "box", state: "connected", sessions: [{ id: "s1", name: "infra", shown: true }] };
    const places = placesOf(
      told({
        hosts: [local, rex],
        sessions: [{ session: "9", program: "bash", exited: false, place: { machine: "rex:box", label: "box", folder: "/srv/infra" } }],
      }),
    );
    expect(places).toContainEqual({ machine: "rex:box", root: "/srv/infra" });
  });

  it("asks for the pull requests of each repository's branch and its worktrees'", () => {
    expect(pullsOf([repo])).toEqual([
      { root: "C:/code/acme", branch: "main" },
      { root: "C:/code/acme", branch: "rate-limits" },
    ]);
    expect(pullsOf([{ ...repo, blocked: { label: "box" } }])).toEqual([]);
  });
});

describe("a workspace's repository", () => {
  it("says the counts, and puts what runs in a worktree under it", () => {
    const [pc] = build(told());
    const acme = pc!.spaces[0]!;
    expect(acme.git).toEqual({ branch: "main", dirty: 3, up: 1, down: 0 });
    expect(acme.items.map((item) => item.key)).toEqual(["1"]);
    expect(acme.trees).toEqual([
      expect.objectContaining({ branch: "rate-limits", pr: { number: 57, url: "https://github.com/o/r/pull/57" } }),
    ]);
    expect(acme.trees?.[0]?.items.map((item) => item.key)).toEqual(["2"]);
  });

  it("says nothing of a closed workspace, or while Git review is not there", () => {
    expect(build(told())[0]!.spaces[1]!.git).toBeUndefined();
    const [pc] = build(told({ git: null }));
    expect(pc!.spaces[0]!.git).toBeUndefined();
    expect(pc!.spaces[0]!.trees).toEqual([]);
  });

  it("says a machine where git can't run is locked", () => {
    const [pc] = build(told({ git: { repos: [{ ...repo, blocked: { label: "box" } }], pulls: [] } }));
    expect(pc!.spaces[0]!.git?.blocked).toEqual({ label: "box" });
  });

  it("says what a press on the lock can do: allow git there, sign in, or nothing", () => {
    const blockedBy = (blocked: { label: string; code?: string; machine?: string }) =>
      build(told({ git: { repos: [{ ...repo, blocked }], pulls: [] } }))[0]!.spaces[0]!.git?.blocked;
    expect(blockedBy({ label: "Ubuntu", code: "git.not-allowed", machine: "wsl:Ubuntu" })).toEqual({
      label: "Ubuntu",
      machine: "wsl:Ubuntu",
      fix: "allow",
    });
    expect(blockedBy({ label: "box", code: "git.sign-in", machine: "ssh:box" })).toMatchObject({ fix: "sign-in" });
    // A machine that is not connected is not let in by a press.
    expect(blockedBy({ label: "devbox", code: "git.not-connected", machine: "rex:devbox" })).toEqual({ label: "devbox" });
  });
});

describe("the rows", () => {
  it("show branches and worktrees only when detailed, and their items below them", () => {
    expect(shape(workspaceRows(snapshot("detailed"), EMPTY_UI))).toEqual([
      "host",
      "space acme branch git",
      "  item 1",
      "  branch rate-limits #57",
      "    item c1",
      "    item 2",
      "space notes",
    ]);
  });

  it("fold a worktree's items into the workspace's own list otherwise", () => {
    const rows = shape(workspaceRows(snapshot("balanced"), EMPTY_UI));
    expect(rows).toEqual(["host", "space acme git", "  item c1", "quiet", "space notes"]);
  });

  it("show no git at all when minimal, and the waiting chip in its place", () => {
    const waiting = told({
      agents: [{ ...told().agents![0]!, state: "wait" }],
    });
    expect(shape(workspaceRows(snapshot("minimal", waiting), EMPTY_UI))[1]).toBe("space acme chip");
    expect(shape(workspaceRows(snapshot("balanced", waiting), EMPTY_UI))[1]).toBe("space acme git");
    expect(shape(workspaceRows(snapshot("balanced", { ...waiting, git: null }), EMPTY_UI))[1]).toBe("space acme chip");
  });

  it("give a worktree's row an item's height", () => {
    const branch = workspaceRows(snapshot("detailed"), EMPTY_UI).find((row) => row.type === "branch")!;
    expect(heightOf(branch, "comfortable")).toBe(34);
    expect(heightOf(branch, "compact")).toBe(28);
  });
});
