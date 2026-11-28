// Reviewer agents: what is read of their answer, where each finding goes, and the whole
// round through the plugin's code: asked, followed, and their findings put on the lines.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { anchorOf, FINDINGS_MAX, parseFindings } from "../src/host/findings.ts";
import { splitPatch } from "../src/host/patch.ts";
import { reviewerPrompt } from "../src/host/prompts.ts";
import { CALLS, type Reviewer, type Snapshot } from "../src/shared.ts";
import { type FakeLume, installLume, type Run, settle } from "./support/lume.ts";

const FILES = ["src/a.rs", "api/schema/openapi.yaml"];

function fence(body: string, lang = "json"): string {
  return ["```" + lang, body, "```"].join("\n");
}

describe("a reviewer's answer", () => {
  it("is read from its last fenced json list", () => {
    const answer = [
      "Two things.",
      fence('[{"path": "nope.rs", "line": 1, "text": "early"}]'),
      "And at the end:",
      fence(
        JSON.stringify([
          { path: "src/a.rs", line: 12, endLine: 14, kind: "question", text: "Why round twice?" },
          { path: "./api/schema/openapi.yaml", line: 3, text: " A nit. ", kind: "nit" },
          { path: "/work/acme/src/a.rs", line: 2, text: "Full path" },
          { path: "elsewhere.rs", line: 1, text: "Not reviewed" },
          { path: "src/a.rs", line: 0, text: "No line" },
          { path: "src/a.rs", line: 4, text: "" },
          { path: "src/a.rs", line: 5, kind: "shout", text: "Unknown kind" },
        ]),
      ),
    ].join("\n");
    expect(parseFindings(answer, FILES)).toEqual([
      { path: "src/a.rs", line: 12, endLine: 14, kind: "question", text: "Why round twice?" },
      { path: "api/schema/openapi.yaml", line: 3, kind: "nit", text: "A nit." },
      { path: "src/a.rs", line: 2, kind: "change", text: "Full path" },
      { path: "src/a.rs", line: 5, kind: "change", text: "Unknown kind" },
    ]);
  });

  it("is an empty list when it found nothing, and nothing when no list can be read", () => {
    expect(parseFindings(fence("[]"), FILES)).toEqual([]);
    expect(parseFindings(fence('{"findings": []}'), FILES)).toEqual([]);
    expect(parseFindings("All good, nothing to say.", FILES)).toBeNull();
    expect(parseFindings(fence("[not json"), FILES)).toBeNull();
    expect(parseFindings(fence('[{"path":"src/a.rs","line":1,"text":"x"}]', "ts"), FILES)).toBeNull();
  });

  it("is kept to a hundred findings", () => {
    const many = Array.from({ length: 150 }, (_, at) => ({ path: "src/a.rs", line: at + 1, text: "x" }));
    expect(parseFindings(fence(JSON.stringify(many)), FILES)).toHaveLength(FINDINGS_MAX);
  });
});

const PATCH = [
  "diff --git a/src/a.rs b/src/a.rs",
  "--- a/src/a.rs",
  "+++ b/src/a.rs",
  "@@ -10,3 +10,4 @@",
  " keep ten",
  "-old eleven",
  "+new eleven",
  "+new twelve",
  " keep thirteen",
  "",
].join("\n");

describe("where a finding goes", () => {
  const hunks = splitPatch(PATCH).hunks;

  it("is on its line, with the line's text, when the line is in the diff", () => {
    expect(anchorOf(hunks, 12)).toEqual({ line: 12, quote: "new twelve", inDiff: true });
    expect(anchorOf(hunks, 10)).toEqual({ line: 10, quote: "keep ten", inDiff: true });
  });

  it("is on the diff's first line otherwise, and nowhere for a file with no diff", () => {
    expect(anchorOf(hunks, 80)).toEqual({ line: 10, quote: "keep ten", inDiff: false });
    expect(anchorOf([], 3)).toBeNull();
  });
});

describe("what a reviewer is asked", () => {
  it("names the files, the focus and the notes, and the form of the answer", () => {
    const text = reviewerPrompt(FILES, { stat: "M src/a.rs", patch: PATCH }, "rounding", "- src/a.rs:12 [change] check");
    expect(text).toContain("- src/a.rs\n- api/schema/openapi.yaml");
    expect(text).toContain("Pay most attention to: rounding");
    expect(text).toContain("- src/a.rs:12 [change] check");
    expect(text).toContain("+new twelve");
    expect(text).toContain("fenced code block marked json");
  });
});

// The round through the plugin's code.

let fake: FakeLume;
const ROOT = "/home/me/proj";
let chatState = "idle";
let replyAt: number | undefined;
let replyText = "";
const asked: { name: string; args: unknown }[] = [];

function repository(run: Run): { stdout?: string; code?: number } {
  const [verb, ...rest] = run.args;
  if (verb === "rev-parse" && rest[0] === "--show-toplevel") return { stdout: `${ROOT}\n` };
  if (verb === "status") {
    return { stdout: ["# branch.oid 0123456789abcdef", "# branch.head main", "1 .M N... 100644 100644 100644 aaa bbb src/a.rs", ""].join("\0") };
  }
  if (verb === "diff" && rest.includes("--patch")) return { stdout: PATCH };
  return { stdout: "" };
}

async function start(): Promise<void> {
  vi.resetModules();
  await import("../src/host.ts");
  await settle(5);
}

beforeEach(() => {
  asked.length = 0;
  chatState = "idle";
  replyAt = undefined;
  fake = installLume(repository, [{ session: "s1", pane: "p1", cwd: ROOT }]);
  fake.agentSessions = [];
  fake.agentCall = (name, args) => {
    asked.push({ name, args });
    if (name === "start") return { ticket: "t1", pane: "p7" };
    if (name === "reply") return { state: chatState, text: replyText, ...(replyAt === undefined ? {} : { at: replyAt }) };
    if (name === "targets" || name === "list") return [];
    return null;
  };
});

afterEach(async () => {
  fake.closeView();
  await settle(60);
});

/** The agents plugin says its sessions changed, the reviewer's chat among them. */
async function chatIs(state: string): Promise<void> {
  chatState = state;
  fake.agentSessions = [{ key: "c7", pane: "p7", kind: "chat", label: "Codex", title: "Review", state, touched: [] }];
  await fake.command("refresh");
  // The code reads the sessions every fifth poll; a view opening reads them at once.
  fake.openView();
  await settle(40);
  fake.closeView();
  await settle(20);
}

describe("a reviewer, through the plugin's code", () => {
  it("is asked in a chat of its own, and its findings come back as notes on the lines", async () => {
    await start();
    await fake.call<Snapshot>(CALLS.startReview, { start: { agent: "codex" }, what: "file", path: "src/a.rs", focus: "rounding", notes: true });
    const started = asked.find((one) => one.name === "start")?.args as Record<string, string>;
    expect(started).toMatchObject({ agent: "codex", job: "review", cwd: ROOT });
    expect(started["text"]).toContain("Pay most attention to: rounding");
    let snap = await fake.call<Snapshot>(CALLS.snapshot);
    expect(snap.reviewers).toEqual([
      expect.objectContaining({ pane: "p7", title: "Review: a.rs", files: ["src/a.rs"], state: "work", findings: 0 }),
    ]);
    expect(fake.toasts.at(-1)).toBe("codex is reviewing 1 file");

    // Its chat works, then ends its turn with two findings, one on a line not in the diff.
    await chatIs("work");
    replyAt = Date.now() + 1000;
    replyText = ["Done.", fence(JSON.stringify([{ path: "src/a.rs", line: 11, text: "Off by one" }, { path: "src/a.rs", line: 90, kind: "nit", text: "Far away" }]))].join("\n");
    await chatIs("done");
    snap = await fake.call<Snapshot>(CALLS.snapshot);
    const [reviewer] = snap.reviewers as Reviewer[];
    expect(reviewer).toMatchObject({ state: "done", findings: 2, first: "src/a.rs", key: "c7" });
    const notes = snap.notes.filter((note) => note.from !== undefined);
    expect(notes.map((note) => [note.line, note.kind, note.text, note.quote, note.sent])).toEqual([
      [11, "change", "Off by one", "new eleven", false],
      [10, "nit", "(Line 90) Far away", "keep ten", false],
    ]);
    expect(fake.toasts.at(-1)).toBe("codex finished: 2 findings on the lines");
    expect(await fake.serve<Reviewer[]>("reviewers")).toHaveLength(1);
  });

  it("says so when its answer holds no findings that can be read", async () => {
    await start();
    await fake.call(CALLS.startReview, { start: { agent: "codex" }, what: "all", notes: false });
    replyAt = Date.now() + 1000;
    replyText = "Looks fine to me.";
    await chatIs("done");
    const [reviewer] = (await fake.call<Snapshot>(CALLS.snapshot)).reviewers;
    expect(reviewer).toMatchObject({ state: "failed", title: "Review: all changes" });
    expect(fake.toasts.at(-1)).toBe("codex finished without findings Lume could read");
  });

  it("is not finished by a turn that ended before it was asked", async () => {
    await start();
    await fake.call(CALLS.startReview, { start: { agent: "codex" }, what: "all", notes: false });
    replyAt = 1;
    replyText = fence("[]");
    await chatIs("idle");
    expect((await fake.call<Snapshot>(CALLS.snapshot)).reviewers[0]?.state).toBe("work");
  });

  it("refuses what is no kind of review", async () => {
    await start();
    await expect(fake.call(CALLS.startReview, { start: { agent: "codex" }, what: "everything" })).rejects.toMatchObject({
      code: "invalid_args",
    });
  });
});
