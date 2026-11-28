// What other plugins are offered: the state of the repositories their folders are in,
// and a branch's pull request, with the events that say the followed one changed.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanRepository, type FakeLume, installLume, type Run, settle } from "./support/lume.ts";

let fake: FakeLume;

async function start(): Promise<void> {
  vi.resetModules();
  await import("../src/host.ts");
  await settle(5);
}

beforeEach(() => {
  fake = installLume(cleanRepository("/home/me/proj"), [{ session: "s1", pane: "p1", cwd: "/home/me/proj" }]);
});

afterEach(async () => {
  fake.closeView();
  await settle(60);
});

describe("the status service", () => {
  it("gives the state of each place's repository", async () => {
    await start();
    const [found] = await fake.serve<{ root: string; branch: string }[]>("status", {
      places: [{ root: "/home/me/proj/src" }],
    });
    expect(found).toMatchObject({ root: "/home/me/proj", branch: "main", dirty: 0 });
  });

  it("refuses a call that names no places", async () => {
    await start();
    await expect(fake.serve("status", {})).rejects.toMatchObject({ code: "invalid_args" });
  });

  it("says when the followed repository changed", async () => {
    await start();
    fake.openView();
    await settle(20);
    const before = fake.notified.length;
    const git = fake.git;
    fake.git = (run: Run) =>
      run.args[0] === "status"
        ? { stdout: "# branch.oid 0123456789abcdef\0# branch.head main\0? new.txt\0" }
        : git(run);
    await fake.command("refresh");
    await settle(150);
    expect(fake.notified.slice(before).map((one) => one.event)).toContain("status");
  });
});

describe("the pull service", () => {
  it("asks gh in the repository's folder", async () => {
    await start();
    const git = fake.git;
    fake.git = (run: Run) =>
      run.program === "gh"
        ? { stdout: '{"number":12,"url":"https://github.com/o/r/pull/12","state":"OPEN"}' }
        : git(run);
    const [pull] = await fake.serve<{ number: number }[]>("pull", {
      places: [{ root: "/home/me/proj", branch: "main" }],
    });
    expect(pull).toMatchObject({ number: 12 });
    const asked = fake.runs.find((run) => run.program === "gh");
    expect(asked).toMatchObject({ cwd: "/home/me/proj", args: ["pr", "view", "main", "--json", "number,url,state"] });
  });
});
