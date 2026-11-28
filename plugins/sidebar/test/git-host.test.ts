// The sidebar's code asking Git review: on a poll that is quicker while the sidebar is
// open, again when Git review says something changed, and not at all once it is gone.
import { beforeAll, describe, expect, it } from "vitest";

import { CALLS, EVENTS, GIT_HIDDEN_MS, GIT_OPEN_MS, type Snapshot } from "../src/shared.ts";
import { type FakeLume, installLume, settle } from "./support/lume.ts";

let fake: FakeLume;
const delays: number[] = [];

const repo = (root: string, dirty: number) => ({
  place: { root },
  root,
  branch: "main",
  ahead: 0,
  behind: 2,
  dirty,
  worktrees: [{ path: root, branch: "main", main: true }],
});

let dirty = 1;

beforeAll(async () => {
  fake = installLume();
  fake.workspaces = [{ name: "acme", open: true, holds: true, current: true, root: "/code/acme" } as never];
  fake.git = {
    status: (places) => places.map((place) => repo((place as { root: string }).root, dirty)),
    pull: (places) => places.map(() => ({ place: { root: "/code/acme" }, branch: "main", number: 9, url: "https://github.com/o/r/pull/9" })),
  };
  const lume = (globalThis as unknown as { lume: { timers: { setTimeout: (run: () => void, ms?: number) => number } } }).lume;
  const set = lume.timers.setTimeout;
  lume.timers.setTimeout = (run, ms = 0) => {
    delays.push(ms);
    return set(run, ms);
  };
  await import("../src/host.ts");
  await settle(5);
});

function last(): Snapshot {
  const sent = fake.posts.filter((post) => post.event === EVENTS.snapshot);
  return sent.at(-1)!.payload as Snapshot;
}

describe("git in the sidebar's code", () => {
  it("asks less often while the sidebar is not open", () => {
    expect(delays).toContain(GIT_HIDDEN_MS);
    expect(delays).not.toContain(GIT_OPEN_MS);
  });

  it("asks each open workspace's folder, and the branch's pull request", async () => {
    fake.openView();
    await settle(40);
    const status = fake.gitCalled.find((call) => call.name === "status");
    expect(status?.args).toEqual({ places: [{ root: "/code/acme" }] });
    expect(fake.gitCalled.find((call) => call.name === "pull")?.args).toEqual({ places: [{ root: "/code/acme", branch: "main" }] });
    const acme = last().hosts[0]!.spaces[0]!;
    expect(last().git).toBe("on");
    expect(acme.git).toEqual({ branch: "main", dirty: 1, up: 0, down: 2, pr: { number: 9, url: "https://github.com/o/r/pull/9" } });
    expect(delays).toContain(GIT_OPEN_MS);
  });

  it("asks for the pull request again only after a while", async () => {
    const pulls = fake.gitCalled.filter((call) => call.name === "pull").length;
    fake.tell("git", { revision: 2 });
    await settle(40);
    expect(fake.gitCalled.filter((call) => call.name === "pull")).toHaveLength(pulls);
  });

  it("reads again when Git review says a repository changed", async () => {
    dirty = 4;
    fake.tell("git", { revision: 3 });
    await settle(40);
    expect(last().hosts[0]!.spaces[0]!.git?.dirty).toBe(4);
  });

  it("shows no git once Git review is gone", async () => {
    fake.git = null;
    fake.tell("workspaces", fake.workspaces);
    await settle(40);
    expect(last().git).toBe("missing");
    expect(last().hosts[0]!.spaces[0]!.git).toBeUndefined();
  });

  it("opens a pull request's address, and only an https one", async () => {
    await fake.call(CALLS.openUrl, { url: "https://github.com/o/r/pull/9" });
    expect(fake.commands.at(-1)).toEqual({ id: "lume.app.open", args: { uri: "https://github.com/o/r/pull/9" } });
    await expect(fake.call(CALLS.openUrl, { url: "file:///etc/passwd" })).rejects.toMatchObject({ code: "invalid" });
  });
});
