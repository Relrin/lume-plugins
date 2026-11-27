import { describe, expect, it } from "vitest";

import {
  defaultRecipient,
  deliverAll,
  fromList,
  fromTargets,
  groupNotes,
  inFolder,
  labelOf,
  type Reach,
  recipientOf,
} from "../src/host/recipients.ts";
import type { Note, Recipient, Target } from "../src/shared.ts";

const ROOT = "D:/Code/acme";

function session(pane: string, more: Partial<Target> = {}): Target {
  return { id: pane, pane, kind: "terminal", label: "Claude", title: "Claude", ...more };
}

function reach(more: Partial<Reach> = {}): Reach {
  return { sessions: [], starts: [], jobs: {}, ...more };
}

function note(id: string, to?: Recipient): Note {
  return {
    id,
    path: "src/tax.rs",
    staged: false,
    side: "additions",
    line: 3,
    kind: "change",
    text: `note ${id}`,
    quote: "",
    ...(to === undefined ? {} : { to }),
    sent: false,
    resolved: false,
    time: 0,
  };
}

const to = (pane: string): Recipient => ({ kind: "session", pane });
const fresh = (profile: string): Recipient => ({ kind: "new", profile });

describe("what the agents plugin tells of", () => {
  it("takes the terminals of a plugin that knows nothing else", () => {
    const found = fromList([
      { pane: "p1", program: "claude", title: "fix tax", cwd: ROOT },
      { program: "no pane" },
      { pane: "p2" },
    ]);
    expect(found).toEqual({
      sessions: [
        { id: "p1", pane: "p1", kind: "terminal", label: "claude", title: "fix tax", cwd: ROOT },
        { id: "p2", pane: "p2", kind: "terminal", label: "agent", title: "agent" },
      ],
      starts: [],
      jobs: {},
    });
    expect(fromList(null).sessions).toEqual([]);
  });

  it("takes sessions, starts and the jobs' profiles, and leaves out what is not one", () => {
    const found = fromTargets({
      sessions: [
        { id: "c1", pane: "p1", kind: "chat", agent: "pi", label: "Pi", title: "Pi", busy: true },
        { id: "x" },
      ],
      starts: [{ profile: "review", agent: "claude", label: "Code review" }, { label: "nobody" }],
      jobs: { review: { profile: "review", label: "Code review" }, commit: { profile: "c" } },
    });
    expect(found.sessions).toEqual([
      { id: "c1", pane: "p1", kind: "chat", agent: "pi", label: "Pi", title: "Pi", busy: true },
    ]);
    expect(found.starts).toEqual([{ profile: "review", agent: "claude", label: "Code review" }]);
    expect(found.jobs).toEqual({
      review: { profile: "review", label: "Code review" },
      commit: { profile: "c", label: "c" },
    });
    expect(fromTargets(undefined)).toEqual({ sessions: [], starts: [], jobs: {} });
  });

  it("takes a recipient from a view only if it is one", () => {
    expect(recipientOf({ kind: "session", pane: "p1", more: 1 })).toEqual(to("p1"));
    expect(recipientOf({ kind: "new", profile: "review" })).toEqual(fresh("review"));
    expect(recipientOf({ kind: "new" })).toEqual({ kind: "new" });
    expect(recipientOf({ kind: "session" })).toBeUndefined();
    expect(recipientOf(null)).toBeUndefined();
  });
});

describe("which sessions are in the repository", () => {
  it("counts its top folder and what is inside, whatever the slashes and a drive's case", () => {
    expect(inFolder("D:\\Code\\acme", ROOT)).toBe(true);
    expect(inFolder("d:/code/acme/src/", ROOT)).toBe(true);
    expect(inFolder("D:/Code/acme-api", ROOT)).toBe(false);
    expect(inFolder("/home/me/Acme", "/home/me/acme")).toBe(false);
    expect(inFolder(undefined, ROOT)).toBe(false);
    expect(inFolder(ROOT, null)).toBe(false);
  });
});

describe("who a note that names nobody goes to", () => {
  const job = { review: { profile: "review", label: "Code review" } };

  it("is the session in this repository when there is exactly one", () => {
    const sessions = [session("p1", { cwd: "D:/Code/other" }), session("p2", { cwd: ROOT })];
    expect(defaultRecipient({ root: ROOT }, reach({ sessions, jobs: job }))).toEqual(to("p2"));
  });

  it("is a new session with the review's profile when none or several are here", () => {
    const two = [session("p1", { cwd: ROOT }), session("p2", { cwd: `${ROOT}/src` })];
    expect(defaultRecipient({ root: ROOT }, reach({ sessions: two, jobs: job }))).toEqual(fresh("review"));
    expect(defaultRecipient({ root: ROOT }, reach({ jobs: job }))).toEqual(fresh("review"));
  });

  it("is the first session when no profile is chosen for reviews, and nobody with none", () => {
    const two = [session("p1", { cwd: ROOT }), session("p2", { cwd: ROOT })];
    expect(defaultRecipient({ root: ROOT }, reach({ sessions: two }))).toEqual(to("p1"));
    expect(defaultRecipient({ root: ROOT }, reach())).toBeNull();
  });
});

describe("a recipient in a few words", () => {
  const all = reach({
    sessions: [session("p1", { title: "fix the tax rounding" }), session("p2")],
    starts: [
      { profile: "review", agent: "claude", label: "Code review" },
      { agent: "pi", label: "Pi" },
    ],
  });

  it("names a session by its agent and its title", () => {
    expect(labelOf(to("p1"), all)).toBe("Claude · fix the tax rounding");
    expect(labelOf(to("p2"), all)).toBe("Claude");
    expect(labelOf(to("gone"), all)).toBe("a session that is closed");
  });

  it("names a new one by its profile or its agent", () => {
    expect(labelOf(fresh("review"), all)).toBe("a new Code review reviewer");
    expect(labelOf({ kind: "new", agent: "pi" }, all)).toBe("a new Pi reviewer");
    expect(labelOf({ kind: "new" }, all)).toBe("a new reviewer");
  });
});

describe("parting the notes by whom they are for", () => {
  const all = reach({
    sessions: [session("p1"), session("p2", { label: "Pi", title: "Pi" })],
    starts: [{ profile: "review", agent: "claude", label: "Code review" }],
  });

  it("groups by recipient, sessions before new ones, and the rest with the fallback", () => {
    const notes = [
      note("a", fresh("review")),
      note("b", to("p2")),
      note("c"),
      note("d", to("p2")),
      note("e", fresh("review")),
    ];
    const grouped = groupNotes(notes, all, to("p1"), false);
    expect(grouped.groups.map((group) => [group.label, group.notes.map((one) => one.id)])).toEqual([
      ["Pi", ["b", "d"]],
      ["Claude", ["c"]],
      ["a new Code review reviewer", ["a", "e"]],
    ]);
    expect(grouped.moved).toBe(0);
    expect(grouped.left).toEqual([]);
    expect(grouped.groups.some((group) => group.rejected)).toBe(false);
  });

  it("sends a note whose session is gone to the fallback, and says how many", () => {
    const grouped = groupNotes([note("a", to("gone")), note("b")], all, to("p1"), false);
    expect(grouped.groups).toHaveLength(1);
    expect(grouped.groups[0]?.notes.map((one) => one.id)).toEqual(["a", "b"]);
    expect(grouped.moved).toBe(1);
  });

  it("leaves a note with nobody to go to", () => {
    const grouped = groupNotes([note("a", to("gone")), note("b", to("p2"))], all, null, false);
    expect(grouped.groups.map((group) => group.label)).toEqual(["Pi"]);
    expect(grouped.left.map((one) => one.id)).toEqual(["a"]);
  });

  it("puts the rejected changes with the fallback, alone if it has no notes", () => {
    const withNotes = groupNotes([note("a"), note("b", to("p2"))], all, to("p1"), true);
    expect(withNotes.groups.filter((group) => group.rejected).map((group) => group.label)).toEqual([
      "Claude",
    ]);
    const alone = groupNotes([note("b", to("p2"))], all, to("p1"), true);
    expect(alone.groups.map((group) => [group.label, group.notes.length, group.rejected])).toEqual([
      ["Pi", 1, false],
      ["Claude", 0, true],
    ]);
    // Nobody is the fallback: they go with the first there is.
    const none = groupNotes([note("b", to("p2"))], all, null, true);
    expect(none.groups.map((group) => group.rejected)).toEqual([true]);
  });

  it("sends everything to one recipient when one is named for all", () => {
    const notes = [note("a", to("p2")), note("b"), note("c", fresh("review"))];
    const grouped = groupNotes(notes, all, to("p1"), true, to("p2"));
    expect(grouped.groups).toHaveLength(1);
    expect(grouped.groups[0]).toMatchObject({ to: to("p2"), rejected: true });
    expect(grouped.groups[0]?.notes).toHaveLength(3);
    expect(grouped.moved).toBe(0);
  });
});

describe("sending to each recipient in turn", () => {
  const all = reach({ sessions: [session("p1"), session("p2"), session("p3")] });
  const groups = groupNotes(
    [note("a", to("p1")), note("b", to("p2")), note("c", to("p3"))],
    all,
    null,
    false,
  ).groups;
  class Declined extends Error {}
  const isDecline = (error: unknown) => error instanceof Declined;

  it("goes on after one that failed, and says why it did", async () => {
    const asked: string[] = [];
    const went = await deliverAll(
      groups,
      async (group) => {
        asked.push(group.to.kind === "session" ? group.to.pane : "new");
        if (asked.length === 2) throw new Error("The agent is still working.");
      },
      isDecline,
    );
    expect(asked).toEqual(["p1", "p2", "p3"]);
    expect(went.map((one) => one.went)).toEqual(["sent", "failed", "sent"]);
    expect(went[1]?.why).toBe("The agent is still working.");
  });

  it("stops asking after the user declined, and what was not asked is not sent", async () => {
    const asked: string[] = [];
    const went = await deliverAll(
      groups,
      async (group) => {
        asked.push(group.to.kind === "session" ? group.to.pane : "new");
        if (asked.length === 2) throw new Declined("no");
      },
      isDecline,
    );
    expect(asked).toEqual(["p1", "p2"]);
    expect(went.map((one) => one.went)).toEqual(["sent", "declined", "skipped"]);
  });
});
