import { describe, expect, it } from "vitest";

import { parseWorktrees } from "../src/host/patch.ts";
import {
  AT_ONCE,
  BLOCKED_MS,
  NO_GH_MS,
  type Output,
  parsePull,
  PULL_MS,
  Repos,
  type Runner,
  STATUS_MS,
} from "../src/host/repos.ts";
import type { Known } from "../src/shared.ts";

const STATUS = [
  "# branch.oid 0123456789abcdef",
  "# branch.head main",
  "# branch.upstream origin/main",
  "# branch.ab +2 -1",
  "1 .M N... 100644 100644 100644 aaa bbb src/a.rs",
  "1 M. N... 100644 100644 100644 aaa bbb src/a.rs",
  "? notes.md",
  "",
].join("\0");

const WORKTREES = [
  "worktree C:/code/acme",
  "HEAD 0123456789abcdef",
  "branch refs/heads/main",
  "",
  "worktree C:/code/acme-limits",
  "HEAD fedcba9876543210",
  "branch refs/heads/rate-limits",
  "",
  "",
].join("\0");

interface Call {
  readonly program: "git" | "gh";
  readonly at: Known;
  readonly args: readonly string[];
}

function runner(answer: (call: Call) => Output | Promise<Output>): Runner & { calls: Call[]; clock: number } {
  const made = {
    calls: [] as Call[],
    clock: 1_000_000,
    git: async (at: Known, args: readonly string[]) => {
      const call = { program: "git" as const, at, args };
      made.calls.push(call);
      return answer(call);
    },
    gh: async (at: Known, args: readonly string[]) => {
      const call = { program: "gh" as const, at, args };
      made.calls.push(call);
      return answer(call);
    },
    now: () => made.clock,
  };
  return made;
}

const ok = (stdout: string): Output => ({ stdout, stderr: "", code: 0 });

function repository(call: Call): Output {
  if (call.program === "gh") {
    return ok(JSON.stringify({ number: 57, url: "https://github.com/o/r/pull/57", state: "OPEN" }));
  }
  if (call.args[0] === "rev-parse") return ok("C:/code/acme\n");
  if (call.args[0] === "status") return ok(STATUS);
  if (call.args[0] === "worktree") return ok(WORKTREES);
  throw new Error(`unexpected ${call.args.join(" ")}`);
}

describe("parseWorktrees", () => {
  it("reads each worktree, the first as the main one", () => {
    expect(parseWorktrees(WORKTREES)).toEqual([
      { path: "C:/code/acme", branch: "main", head: "01234567", main: true },
      { path: "C:/code/acme-limits", branch: "rate-limits", head: "fedcba98", main: false },
    ]);
  });

  it("leaves out a bare repository's own entry and keeps a detached one", () => {
    const text = ["worktree /srv/r.git", "bare", "", "worktree /srv/r-x", "HEAD 1111111122", "detached", "", ""].join(
      "\0",
    );
    expect(parseWorktrees(text)).toEqual([{ path: "/srv/r-x", branch: null, head: "11111111", main: true }]);
  });
});

describe("parsePull", () => {
  it("reads gh's answer and nothing else", () => {
    expect(parsePull('{"number":3,"url":"u","state":"OPEN"}')).toEqual({ number: 3, url: "u", state: "OPEN" });
    expect(parsePull("no pull requests found")).toBeNull();
    expect(parsePull('{"number":"3"}')).toBeNull();
  });
});

describe("Repos.status", () => {
  it("says the branch, the changed paths once each, the commits and the worktrees", async () => {
    const run = runner(repository);
    const [found] = await new Repos(run).status([{ root: "C:\\code\\acme\\src" }]);
    expect(found).toEqual({
      place: { root: "C:\\code\\acme\\src" },
      root: "C:/code/acme",
      branch: "main",
      head: "01234567",
      upstream: "origin/main",
      ahead: 2,
      behind: 1,
      dirty: 2,
      worktrees: [
        { path: "C:/code/acme", branch: "main", head: "01234567", main: true },
        { path: "C:/code/acme-limits", branch: "rate-limits", head: "fedcba98", main: false },
      ],
    });
  });

  it("asks git again only once what it said is old, and the worktrees less often", async () => {
    const run = runner(repository);
    const repos = new Repos(run);
    await repos.status([{ root: "C:/code/acme" }]);
    await repos.status([{ root: "C:/code/acme" }]);
    expect(run.calls.filter((call) => call.args[0] === "status")).toHaveLength(1);
    run.clock += STATUS_MS;
    await repos.status([{ root: "C:/code/acme" }]);
    expect(run.calls.filter((call) => call.args[0] === "status")).toHaveLength(2);
    expect(run.calls.filter((call) => call.args[0] === "worktree")).toHaveLength(1);
    expect(run.calls.filter((call) => call.args[0] === "rev-parse")).toHaveLength(1);
  });

  it("reads again at once what the plugin itself changed", async () => {
    const run = runner(repository);
    const repos = new Repos(run);
    await repos.status([{ root: "C:/code/acme" }]);
    repos.forget({ root: "C:\\code\\acme" });
    await repos.status([{ root: "C:/code/acme" }]);
    expect(run.calls.filter((call) => call.args[0] === "status")).toHaveLength(2);
  });

  it("says null for a folder in no repository", async () => {
    const run = runner((call) => (call.args[0] === "rev-parse" ? { stdout: "", stderr: "", code: 128 } : repository(call)));
    expect(await new Repos(run).status([{ root: "C:/tmp" }])).toEqual([null]);
  });

  it("runs no more than a few commands at once", async () => {
    let running = 0;
    let most = 0;
    const run = runner(async (call) => {
      running += 1;
      most = Math.max(most, running);
      await new Promise((go) => setTimeout(go, 5));
      running -= 1;
      return call.args[0] === "rev-parse" ? ok(`${call.at.root}\n`) : repository(call);
    });
    const places = Array.from({ length: 12 }, (_, at) => ({ root: `C:/r${at}` }));
    await new Repos(run).status(places);
    expect(most).toBeLessThanOrEqual(AT_ONCE);
  });

  it("says a machine where git can't run is blocked, and leaves it alone a while", async () => {
    const run = runner(() => {
      throw Object.assign(new Error("not allowed"), { code: "git.not-allowed", data: { machine: "m1", label: "devbox" } });
    });
    const repos = new Repos(run);
    const place = { machine: "m1", label: "m1", root: "/srv/infra" };
    const [first] = await repos.status([place]);
    expect(first?.blocked).toEqual({ code: "git.not-allowed", machine: "m1", label: "devbox" });
    await repos.status([place]);
    expect(run.calls).toHaveLength(1);
    run.clock += BLOCKED_MS;
    await repos.status([place]);
    expect(run.calls).toHaveLength(2);
  });
});

describe("Repos.pull", () => {
  const ask = { root: "C:/code/acme", branch: "rate-limits" };

  it("gives an open pull request, and keeps it a while", async () => {
    const run = runner(repository);
    const repos = new Repos(run);
    expect(await repos.pull([ask])).toEqual([
      { place: { root: "C:/code/acme" }, branch: "rate-limits", number: 57, url: "https://github.com/o/r/pull/57", state: "OPEN" },
    ]);
    await repos.pull([ask]);
    expect(run.calls).toHaveLength(1);
    expect(run.calls[0]?.args).toEqual(["pr", "view", "rate-limits", "--json", "number,url,state"]);
    run.clock += PULL_MS;
    await repos.pull([ask]);
    expect(run.calls).toHaveLength(2);
  });

  it("says nothing of a merged one, or of a branch with none", async () => {
    const merged = runner(() => ok('{"number":1,"url":"u","state":"MERGED"}'));
    expect(await new Repos(merged).pull([ask])).toEqual([null]);
    const none = runner(() => ({ stdout: "", stderr: 'no pull requests found for branch "x"', code: 1 }));
    expect(await new Repos(none).pull([ask])).toEqual([null]);
  });

  it("stops asking a machine whose gh is missing or signed out", async () => {
    for (const answer of [
      () => {
        throw Object.assign(new Error("missing"), { code: "program_missing" });
      },
      () => ({ stdout: "", stderr: "To get started with GitHub CLI, please run:  gh auth login", code: 4 }),
    ]) {
      const run = runner(answer);
      const repos = new Repos(run);
      await repos.pull([ask]);
      await repos.pull([{ ...ask, branch: "main" }]);
      expect(run.calls).toHaveLength(1);
      run.clock += NO_GH_MS;
      await repos.pull([{ ...ask, branch: "main" }]);
      expect(run.calls).toHaveLength(2);
    }
  });
});
