// Repositories on other machines: found from where a session is, read with the git that
// is there, and each way that can fail told apart, with the user asked only on a press.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { folderOf, reportedFolder, reportedPlace } from "../src/host/places.ts";
import { defaultRecipient, fromTargets, inRepository } from "../src/host/recipients.ts";
import { CALLS, FAILURES, type Snapshot } from "../src/shared.ts";
import { cleanRepository, type FakeLume, installLume, LumeError, type Session, settle } from "./support/lume.ts";

const UBUNTU = { machine: "wsl:Ubuntu", label: "Ubuntu", kind: "wsl" };

/** A session in WSL, in a folder of the project there. */
const inWsl: Session = {
  session: "s1",
  pane: "p1",
  place: { ...UBUNTU, folder: "/home/me/proj/src" },
};

/** Git as a machine answers that cannot be used, for every command. */
function failing(code: string): (run: { machine?: string }) => never {
  return (run) => {
    throw new LumeError(code, `${code} on ${run.machine}`, { machine: run.machine, label: "Ubuntu" });
  };
}

let fake: FakeLume;

/** Starts the plugin's code afresh, against `fake`. */
async function start(): Promise<void> {
  vi.resetModules();
  await import("../src/host.ts");
  await settle(5);
}

async function snapshot(): Promise<Snapshot> {
  return fake.call<Snapshot>(CALLS.snapshot);
}

beforeEach(() => {
  fake = installLume(cleanRepository("/home/me/proj"), [inWsl]);
});

afterEach(async () => {
  fake.closeView();
  await settle(60);
});

describe("where a session is", () => {
  it("reads a folder from a session's address, and a place from its report", () => {
    expect(folderOf("file:///C:/code/proj")).toBe("C:\\code\\proj");
    expect(folderOf("file://host/home/me/proj")).toBe("/home/me/proj");
    expect(folderOf("/home/me")).toBe("/home/me");
    expect(reportedFolder({ url: "file:///C:/code/a%20b" })).toBe("C:\\code\\a b");
    expect(reportedFolder({})).toBeNull();
    expect(reportedPlace({ ...UBUNTU, folder: "/srv" })).toEqual({
      machine: "wsl:Ubuntu",
      label: "Ubuntu",
      root: "/srv",
    });
    // A place with no folder names no repository.
    expect(reportedPlace(UBUNTU)).toBeNull();
  });

  it("matches a session to a repository by machine as well as folder", () => {
    const here = { cwd: "/home/me/proj/src" };
    const there = { place: { machine: "wsl:Ubuntu", label: "Ubuntu", folder: "/home/me/proj/src" } };
    expect(inRepository(here, { root: "/home/me/proj" })).toBe(true);
    expect(inRepository(there, { root: "/home/me/proj" })).toBe(false);
    expect(inRepository(there, { machine: "wsl:Ubuntu", root: "/home/me/proj" })).toBe(true);
    expect(inRepository(here, { machine: "wsl:Ubuntu", root: "/home/me/proj" })).toBe(false);
    expect(inRepository(there, { machine: "ssh:devbox", root: "/home/me/proj" })).toBe(false);
  });

  it("never offers a new session for a repository on another machine", () => {
    const reach = fromTargets({
      sessions: [
        { id: "a", pane: "pa", kind: "terminal", label: "Claude Code", title: "x", cwd: "/home/me/proj" },
        {
          id: "b",
          pane: "pb",
          kind: "terminal",
          label: "Claude Code on Ubuntu",
          title: "y",
          place: { machine: "wsl:Ubuntu", label: "Ubuntu", folder: "/home/me/proj" },
        },
      ],
      starts: [{ profile: "review", agent: "claude", label: "Review" }],
      jobs: { review: { profile: "review", label: "Review" } },
    });
    expect(reach.sessions[1]?.place?.machine).toBe("wsl:Ubuntu");
    expect(defaultRecipient({ machine: "wsl:Ubuntu", root: "/home/me/proj" }, reach)).toEqual({
      kind: "session",
      pane: "pb",
    });
    expect(defaultRecipient({ machine: "ssh:devbox", root: "/home/me/proj" }, reach)).toBeNull();
    // Here, the one session in the repository; it is the local one, not the one in WSL.
    expect(defaultRecipient({ root: "/home/me/proj" }, reach)).toEqual({ kind: "session", pane: "pa" });
  });
});

describe("a repository on another machine", () => {
  it("is found and read with the git that is there", async () => {
    await start();
    const snap = await snapshot();
    expect(snap.problem).toBeNull();
    expect(snap.repository).toMatchObject({
      root: "/home/me/proj",
      machine: "wsl:Ubuntu",
      machineLabel: "Ubuntu",
      name: "proj",
      branch: "main",
    });
    expect(snap.repositories).toEqual([{ machine: "wsl:Ubuntu", label: "Ubuntu", root: "/home/me/proj" }]);
    expect(fake.runs[0]).toEqual({
      args: ["rev-parse", "--show-toplevel"],
      cwd: "/home/me/proj/src",
      machine: "wsl:Ubuntu",
    });
    // Every command goes there; none is run on this machine.
    expect(fake.runs.every((run) => run.machine === "wsl:Ubuntu")).toBe(true);
    expect(fake.kv.get("root")).toEqual({ machine: "wsl:Ubuntu", root: "/home/me/proj" });
  });

  it("says it is not allowed there, and asks only when the button is pressed", async () => {
    fake.git = failing("machine_not_allowed");
    await start();
    const snap = await snapshot();
    expect(snap.repository).toBeNull();
    expect(snap.problem).toMatchObject({
      code: FAILURES.notAllowed,
      machine: "wsl:Ubuntu",
      label: "Ubuntu",
    });
    expect(snap.problem?.message).toContain("not allowed to run git on Ubuntu");
    expect(snap.blocked.map((one) => one.code)).toEqual([FAILURES.notAllowed]);
    expect(fake.asked).toEqual([]);

    fake.git = cleanRepository("/home/me/proj");
    const after = await fake.call<Snapshot>(CALLS.allowMachine, { machine: "wsl:Ubuntu" });
    expect(fake.asked).toHaveLength(1);
    expect(fake.asked[0]?.machine).toBe("wsl:Ubuntu");
    expect(fake.asked[0]?.reason).toMatch(/runs git there/);
    expect(after.repository?.machine).toBe("wsl:Ubuntu");
    expect(after.problem).toBeNull();
    expect(after.blocked).toEqual([]);
  });

  it("keeps a no as a no, and says so", async () => {
    fake.git = failing("machine_not_allowed");
    await start();
    await snapshot();
    fake.allow = false;
    await expect(fake.call(CALLS.allowMachine, { machine: "wsl:Ubuntu" })).rejects.toMatchObject({
      code: FAILURES.declined,
    });
  });

  it("has the user sign in where the machine wants them to", async () => {
    fake.git = failing("sign_in");
    await start();
    const snap = await snapshot();
    expect(snap.problem).toMatchObject({ code: FAILURES.signIn, machine: "wsl:Ubuntu" });
    expect(fake.signIns).toEqual([]);
    fake.git = cleanRepository("/home/me/proj");
    const after = await fake.call<Snapshot>(CALLS.signIn, { machine: "wsl:Ubuntu" });
    expect(fake.signIns).toEqual(["wsl:Ubuntu"]);
    expect(after.repository?.root).toBe("/home/me/proj");
  });

  it("lets another plugin ask the same of the user, by its service", async () => {
    fake.git = failing("machine_not_allowed");
    await start();
    await snapshot();
    fake.git = cleanRepository("/home/me/proj");
    await fake.serve("machine.unblock", { machine: "wsl:Ubuntu", how: "allow" });
    expect(fake.asked.map((one) => one.machine)).toEqual(["wsl:Ubuntu"]);
    expect((await snapshot()).blocked).toEqual([]);
    await fake.serve("machine.unblock", { machine: "wsl:Ubuntu", how: "sign-in" });
    expect(fake.signIns).toEqual(["wsl:Ubuntu"]);
    fake.allow = false;
    await expect(fake.serve("machine.unblock", { machine: "wsl:Ubuntu", how: "allow" })).rejects.toMatchObject({
      code: FAILURES.declined,
    });
    await expect(fake.serve("machine.unblock", { machine: "wsl:Ubuntu", how: "open" })).rejects.toMatchObject({
      code: "invalid_args",
    });
  });

  it("tells no git, a folder that is gone and a machine that is not connected apart", async () => {
    const cases: [string, string, RegExp][] = [
      ["program_missing", FAILURES.noGit, /no git on Ubuntu/],
      ["cannot_run", FAILURES.noGit, /cannot run programs/],
      ["folder_missing", FAILURES.folderGone, /not there on Ubuntu/],
      ["not_connected", FAILURES.notConnected, /Ubuntu is not connected/],
    ];
    for (const [given, code, words] of cases) {
      fake = installLume(failing(given), [inWsl]);
      await start();
      const snap = await snapshot();
      expect(snap.problem?.code).toBe(code);
      expect(snap.problem?.message).toMatch(words);
      expect(snap.problem?.machine).toBe("wsl:Ubuntu");
    }
  });

  it("does not remember a lookup that failed as no repository", async () => {
    fake.git = failing("not_connected");
    await start();
    expect((await snapshot()).repository).toBeNull();
    // The same folder, once the machine can be reached: found, without anything forgotten first.
    fake.git = cleanRepository("/home/me/proj");
    await fake.command("refresh");
    expect((await snapshot()).repository?.root).toBe("/home/me/proj");
  });

  it("lets go of what was read when the machine can no longer be used", async () => {
    await start();
    expect((await snapshot()).repository).not.toBeNull();
    fake.git = failing("not_connected");
    await fake.command("refresh");
    const snap = await snapshot();
    expect(snap.repository).toBeNull();
    expect(snap.problem?.code).toBe(FAILURES.notConnected);
  });

  it("is read every 5 seconds, and one here every 2", async () => {
    await start();
    await snapshot();
    fake.openView();
    await settle(5);
    expect(fake.timers).toContain(5000);
    expect(fake.timers).not.toContain(2000);
    fake.closeView();

    fake = installLume(cleanRepository("C:/code/proj"), [{ session: "s2", cwd: "C:\\code\\proj" }]);
    await start();
    await snapshot();
    fake.openView();
    await settle(5);
    expect(fake.timers).toContain(2000);
  });

  it("keeps a review of a repository here under the key it always had", async () => {
    const note = {
      id: "n1",
      path: "a.txt",
      staged: false,
      side: "additions",
      line: 1,
      kind: "nit",
      text: "kept from before",
      quote: "x",
      sent: false,
      resolved: false,
      time: 1,
    };
    fake = installLume(cleanRepository("C:/code/proj"), [{ session: "s2", cwd: "C:\\code\\proj" }]);
    fake.kv.set("review:C:/code/proj", { marks: {}, notes: [note] });
    await start();
    const snap = await snapshot();
    expect(snap.repository?.root).toBe("C:/code/proj");
    expect(snap.repository?.machine).toBeUndefined();
    expect(fake.runs.every((run) => run.machine === undefined)).toBe(true);
    expect(snap.notes.map((one) => one.text)).toEqual(["kept from before"]);
    // The repository followed last is kept as it always was, too: its folder alone.
    expect(fake.kv.get("root")).toBe("C:/code/proj");
  });

  it("keeps a review of a repository elsewhere under a key that names its machine", async () => {
    await start();
    await snapshot();
    await fake.call(CALLS.note, {
      op: "add",
      note: { path: "a.txt", staged: false, side: "additions", line: 1, kind: "nit", text: "tidy", quote: "x" },
    });
    expect(fake.kv.has("review@wsl:Ubuntu:/home/me/proj")).toBe(true);
    expect(fake.kv.has("review:/home/me/proj")).toBe(false);
  });

  it("follows a session of this machine from its address", async () => {
    fake = installLume(cleanRepository("C:/code/proj"), []);
    await start();
    fake.report("cwd", "s3", { url: "file:///C:/code/proj/src" });
    await settle(20);
    const local = fake.runs.find((run) => run.args[0] === "rev-parse");
    expect(local).toEqual({ args: ["rev-parse", "--show-toplevel"], cwd: "C:\\code\\proj\\src" });
    expect((await snapshot()).repository?.root).toBe("C:/code/proj");
  });

  it("follows a session that went into a folder of another machine, once", async () => {
    fake = installLume(cleanRepository("/home/me/proj"), []);
    await start();
    fake.report("place", "s1", { ...UBUNTU, folder: "/home/me/proj" });
    await settle(20);
    expect((await snapshot()).repository?.machine).toBe("wsl:Ubuntu");
    const looked = fake.runs.filter((run) => run.args[1] === "--show-toplevel").length;
    // Said again with each change of the session's state: nothing new.
    fake.report("place", "s1", { ...UBUNTU, folder: "/home/me/proj" });
    await settle(20);
    expect(fake.runs.filter((run) => run.args[1] === "--show-toplevel").length).toBe(looked);
  });

  it("has no agent write for a repository elsewhere, and runs nothing for it", async () => {
    await start();
    await snapshot();
    const before = fake.runs.length;
    await expect(fake.call(CALLS.draftPull, {})).rejects.toMatchObject({ code: FAILURES.elsewhere });
    await expect(fake.call(CALLS.draftCommit, {})).rejects.toMatchObject({ code: FAILURES.elsewhere });
    // Nothing was pushed for the pull request, nor read for either.
    expect(fake.runs.length).toBe(before);
  });
});
