// The button in the top bar counts the changed files. With no view open nothing polls
// the repository, and what an agent writes ends no terminal's command: the count follows
// the agents plugin's sessions instead.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { cleanRepository, type FakeLume, type Git, installLume, settle } from "./support/lume.ts";

const ROOT = "/home/me/proj";

const agent = {
  key: "a1",
  agent: "claude",
  label: "Claude Code",
  title: "Fix the rounding",
  state: "work",
  cwd: ROOT,
  touched: [] as string[],
};

let fake: FakeLume;

async function start(): Promise<void> {
  vi.resetModules();
  await import("../src/host.ts");
  await settle(100);
}

/** What the button counts now. */
function count(): string | undefined {
  return fake.statuses.filter((one) => one.id === "git").at(-1)?.text;
}

/** How many times git was asked how the tree stands. */
function readings(): number {
  return fake.runs.filter((run) => run.args[0] === "status").length;
}

/** Git as it answers once a file was written. */
function written(git: Git): Git {
  return (run) =>
    run.args[0] === "status" ? { stdout: "# branch.oid 0123456789abcdef\0# branch.head main\0? new.txt\0" } : git(run);
}

beforeEach(() => {
  fake = installLume(cleanRepository(ROOT), [{ session: "s1", pane: "p1", cwd: ROOT }]);
  fake.agentSessions = [agent];
});

afterEach(async () => {
  await settle(60);
});

describe("the button's count", () => {
  it("is read again once an agent stops working", async () => {
    await start();
    expect(count()).toBe("");
    fake.git = written(fake.git);
    await settle(200);
    // Nothing reads the repository of itself while no view is open.
    expect(count()).toBe("");
    fake.agentSessions = [{ ...agent, state: "done" }];
    fake.agentEvent("sessions");
    await settle(200);
    expect(count()).toBe("1");
  });

  it("is read again while an agent works, as the files it changed grow", async () => {
    await start();
    fake.git = written(fake.git);
    fake.agentSessions = [{ ...agent, touched: [`${ROOT}/new.txt`] }];
    fake.agentEvent("sessions");
    await settle(200);
    expect(count()).toBe("1");
  });

  it("is not read again for news of a session that wrote nothing", async () => {
    await start();
    const before = readings();
    fake.agentSessions = [{ ...agent, title: "Fix the rounding in invoices" }];
    fake.agentEvent("sessions");
    await settle(200);
    expect(readings()).toBe(before);
  });
});

describe("pressing the button", () => {
  const panel = { id: "lume.panel.show", args: { panel: "addons.git-review.changes" } };

  it("opens the review, and the changed files and history beside it once something changed", async () => {
    await start();
    // The count is older than the repository: a file was written since it was read.
    fake.git = written(fake.git);
    await fake.command("open");
    expect(fake.opened).toContain("review");
    expect(fake.executed).toContainEqual(panel);
  });

  it("leaves the panel as it is while nothing changed", async () => {
    await start();
    await fake.command("open");
    expect(fake.opened).toContain("review");
    expect(fake.executed).not.toContainEqual(panel);
  });
});
