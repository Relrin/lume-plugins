// Runs without a pane, against the stand-in agent run as a real program: to the end,
// stopped on the way, the agent's questions answered by the run's rule, what a run is
// held to, and the words on the command line that start one.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { PermissionRequest } from "../src/host/acp.ts";
import { folderFrom, folderOf, listLines, parseRun, RUN_USAGE, runVerb, type VerbStep } from "../src/host/cli.ts";
import { answerFor, LIMITS, type Limits, Runs, type Step } from "../src/host/runs.ts";
import { type Config, EMPTY_CONFIG, ERRORS, type Profile } from "../src/shared.ts";
import { type FakeLume, installLume } from "./support/lume.ts";

const AGENT = fileURLToPath(new URL("./fixtures/stand-in-agent.mjs", import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), "lume-agents-runs-"));

let fake: FakeLume;
let home: string;

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), "lume-stand-in-"));
  fake = installLume({ "standin-acp": [process.execPath, AGENT] }, ["standin-shut"]);
});

afterEach(() => fake.cleanUp());

function profile(more: Partial<Profile> = {}): Profile {
  return { id: "quick", name: "Quick", agent: "standin", ...more };
}

function config(more: Partial<Config> = {}, args: string[] = []): Config {
  return {
    ...EMPTY_CONFIG,
    custom: [
      {
        id: "standin",
        label: "Stand-in",
        tui: { program: "standin", args: [] },
        acp: { program: "standin-acp", args },
        resume: [],
        custom: true,
        env: { STAND_IN_HOME: home },
      },
      {
        id: "terminal-only",
        label: "Terminal only",
        tui: { program: "plain", args: [] },
        acp: null,
        resume: [],
        custom: true,
      },
    ],
    profiles: [profile(), profile({ id: "auto", name: "Auto", mode: "auto" }), profile({ id: "noted", name: "Noted", notes: "Keep it short." })],
    defaults: { agent: "standin" },
    ...more,
  };
}

function runs(with_: Config = config(), limits: Partial<Limits> = {}): Runs {
  return new Runs(
    {
      config: async () => with_,
      workspace: async () => ({ key: "ws", name: "ws", root: cwd }),
      found: async (agent) => ({ tui: true, acp: agent.acp !== null }),
      folder: async () => cwd,
    },
    { ...LIMITS, holdMs: 2_000, ...limits },
  );
}

/** Asks for a run's text until it ends, and gives all of it with how it ended. */
async function toTheEnd(all: Runs, ticket: string): Promise<{ text: string; last: Step; asks: number }> {
  let text = "";
  let at = 0;
  for (let asks = 1; ; asks += 1) {
    const step = await all.step(ticket, at);
    text += step.text;
    at = step.at;
    if (step.state !== "running") return { text, last: step, asks };
  }
}

describe("a run without a pane", () => {
  it("goes to its end and gives the agent's answer as text", async () => {
    const all = runs();
    const started = await all.start({ profile: "quick", prompt: "a short one" });
    expect(started).toMatchObject({ agent: "standin", profile: "quick" });
    const { text, last } = await toTheEnd(all, started.ticket);
    expect(text).toBe("A short answer, as asked.");
    expect(last).toMatchObject({ state: "done", stop: "end_turn", at: text.length });
    // The agent was asked to let go of the session, and its program ended.
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(fake.started[0]?.killed).toBe(true);
    expect(all.live).toBe(0);
  });

  it("is with the default agent where no profile is named or chosen", async () => {
    const all = runs();
    const started = await all.start({ prompt: "a short one" });
    expect(started.agent).toBe("standin");
    expect(started.profile).toBeUndefined();
    expect((await toTheEnd(all, started.ticket)).last.state).toBe("done");
  });

  it("is with the profile new sessions use where one is chosen", async () => {
    const all = runs(config({ uses: { sessions: "noted" } }));
    expect((await all.start({ prompt: "a short one" })).profile).toBe("noted");
  });

  it("gives the text since a place in it, and nothing twice", async () => {
    const all = runs();
    const started = await all.start({ profile: "quick", prompt: "a short one" });
    const { text } = await toTheEnd(all, started.ticket);
    const again = await all.step(started.ticket, 8);
    expect(again.text).toBe(text.slice(8));
    expect((await all.step(started.ticket, text.length)).text).toBe("");
  });

  it("is stopped on the way when asked, and its program ended", async () => {
    const all = runs();
    const started = await all.start({ profile: "quick", prompt: "count slow" });
    const first = await all.step(started.ticket, 0);
    expect(first.state).toBe("running");
    expect(first.text).toContain("Counting slowly.");
    const stopped = await all.step(started.ticket, first.at, true);
    expect(stopped.state).toBe("cancelled");
    await new Promise((resolve) => setTimeout(resolve, 600));
    expect(fake.started[0]?.killed).toBe(true);
    expect(all.live).toBe(0);
  });

  it("says no to the agent's question unless told otherwise", async () => {
    const all = runs();
    const started = await all.start({ profile: "auto", prompt: "fix the rounding" });
    const { text, last } = await toTheEnd(all, started.ticket);
    expect(last.state).toBe("done");
    expect(text).toBe("Left as it was. Tell me what to do instead.");
  });

  it("says yes where it is left to a profile that lets edits through", async () => {
    const all = runs();
    const started = await all.start({ profile: "auto", prompt: "fix the rounding", allow: "profile" });
    const { text, last } = await toTheEnd(all, started.ticket);
    expect(last.state).toBe("done");
    expect(text).toContain("rounds once per invoice");
    // Thinking and tools are not part of the answer.
    expect(text).not.toContain("The receipt shows QST 4.69 but");
  });

  it("still says no where the profile it is left to does not let edits through", async () => {
    const all = runs();
    const started = await all.start({ profile: "quick", prompt: "fix the rounding", allow: "profile" });
    expect((await toTheEnd(all, started.ticket)).text).toBe("Left as it was. Tell me what to do instead.");
  });

  it("sends a profile's instructions before the prompt", async () => {
    const all = runs();
    // The instructions hold no word the stand-in agent acts on; the prompt does.
    const started = await all.start({ profile: "noted", prompt: "a short one" });
    expect((await toTheEnd(all, started.ticket)).text).toBe("A short answer, as asked.");
  });

  it("stops collecting at its limit, and says so in the text", async () => {
    const all = runs(config(), { textMax: 20_000, pieceMax: 5_000 });
    const started = await all.start({ profile: "quick", prompt: "go on endless" });
    const { text, last, asks } = await toTheEnd(all, started.ticket);
    expect(last).toMatchObject({ state: "done", stop: "output_limit" });
    expect(text.length).toBeGreaterThan(20_000);
    expect(text.length).toBeLessThan(20_200);
    expect(text).toContain("[Stopped here:");
    // No ask gave more than a piece.
    expect(asks).toBeGreaterThanOrEqual(5);
  });

  it("is stopped when it takes too long", async () => {
    const all = runs(config(), { wallMs: 700 });
    const started = await all.start({ profile: "quick", prompt: "count slow" });
    const { last } = await toTheEnd(all, started.ticket);
    expect(last).toMatchObject({ state: "failed", stop: "time_limit" });
  });

  it("ends as failed, with the code, when the agent's program ends in the middle", async () => {
    const all = runs();
    const started = await all.start({ profile: "quick", prompt: "fail now" });
    const { text, last } = await toTheEnd(all, started.ticket);
    expect(text).toBe("Starting, and then");
    expect(last).toMatchObject({ state: "failed", code: 3, kind: ERRORS.protocol });
    expect(last.message).toContain("asked to fail");
  });

  it("says how to sign in when the agent wants that first", async () => {
    const all = runs(config({}, ["--auth-pick"]));
    const started = await all.start({ profile: "quick", prompt: "a short one" });
    const { last } = await toTheEnd(all, started.ticket);
    expect(last).toMatchObject({ state: "failed", kind: ERRORS.signIn });
    expect(last.message).toContain("Run `standin` in a terminal once and sign in");
  });

  it("is forgotten a while after it ended", async () => {
    const all = runs(config(), { keepMs: 100 });
    const started = await all.start({ profile: "quick", prompt: "a short one" });
    await toTheEnd(all, started.ticket);
    await new Promise((resolve) => setTimeout(resolve, 250));
    await expect(all.step(started.ticket, 0)).rejects.toMatchObject({ code: "not_found" });
  });
});

describe("what a run is not started for", () => {
  it("a profile that is not there", async () => {
    await expect(runs().start({ profile: "nobody", prompt: "hello" })).rejects.toMatchObject({ code: ERRORS.noProfile });
  });

  it("a kind of work no profile is chosen for", async () => {
    await expect(runs().start({ job: "review", prompt: "hello" })).rejects.toMatchObject({ code: ERRORS.jobOff });
    const chosen = runs(config({ uses: { review: "quick" } }));
    expect((await chosen.start({ job: "review", prompt: "a short one" })).profile).toBe("quick");
  });

  it("an agent that has only a terminal", async () => {
    const all = runs(config({ profiles: [profile({ agent: "terminal-only" })] }));
    await expect(all.start({ profile: "quick", prompt: "hello" })).rejects.toMatchObject({ code: ERRORS.notInstalled });
  });

  it("no prompt", async () => {
    await expect(runs().start({ profile: "quick", prompt: "  " })).rejects.toMatchObject({ code: "invalid" });
  });

  it("a fourth, while three are under way", async () => {
    const all = runs();
    const three = await Promise.all([1, 2, 3].map(() => all.start({ profile: "quick", prompt: "count slow" })));
    expect(all.live).toBe(3);
    await expect(all.start({ profile: "quick", prompt: "count slow" })).rejects.toMatchObject({ code: ERRORS.busy });
    // One ends: there is room again.
    await all.step(three[0]?.ticket as string, 0, true);
    const fourth = await all.start({ profile: "quick", prompt: "a short one" });
    expect((await toTheEnd(all, fourth.ticket)).last.state).toBe("done");
    all.shutdown();
    expect(all.live).toBe(0);
  });

  it("a program that is not on the machine: the run says so as it ends", async () => {
    const gone = config();
    const all = runs({ ...gone, custom: gone.custom.map((agent) => (agent.id === "standin" ? { ...agent, acp: { program: "nowhere", args: [] } } : agent)) });
    const started = await all.start({ profile: "quick", prompt: "hello" });
    expect((await toTheEnd(all, started.ticket)).last).toMatchObject({ state: "failed", kind: ERRORS.notInstalled });
  });
});

describe("the answer to an agent's question, by a run's rule", () => {
  const request = (kinds: string[]): PermissionRequest => ({
    sessionId: "s",
    toolCall: { toolCallId: "t" },
    options: kinds.map((kind) => ({ optionId: kind, name: kind, kind })),
  });

  it("is the option that says no once", () => {
    expect(answerFor(request(["allow_once", "allow_always", "reject_once"]), "deny", profile({ mode: "auto" }))).toEqual({
      outcome: "selected",
      optionId: "reject_once",
    });
  });

  it("is that the question was dropped, where the agent offers no such option", () => {
    expect(answerFor(request(["allow_once", "reject_always"]), "deny", null)).toEqual({ outcome: "cancelled" });
  });

  it("is yes once, and never yes for good, where the profile lets edits through", () => {
    expect(answerFor(request(["allow_always", "allow_once", "reject_once"]), "profile", profile({ mode: "auto" }))).toEqual({
      outcome: "selected",
      optionId: "allow_once",
    });
    expect(answerFor(request(["allow_always", "reject_once"]), "profile", profile({ mode: "auto" }))).toEqual({
      outcome: "selected",
      optionId: "reject_once",
    });
    expect(answerFor(request(["allow_once", "reject_once"]), "profile", profile({ mode: "read" })).optionId).toBe("reject_once");
    expect(answerFor(request(["allow_once", "reject_once"]), "profile", null).optionId).toBe("reject_once");
  });
});

describe("what was typed after `lume agent run`", () => {
  it("is options and a prompt", () => {
    expect(parseRun(["--profile", "code-review", "Review", "the", "last", "commit"], undefined)).toEqual({
      ok: true,
      profile: "code-review",
      allow: "deny",
      prompt: "Review the last commit",
    });
    expect(parseRun(["--cwd=../api", "--allow-edits", "-p", "fix", "Do it"], undefined)).toEqual({
      ok: true,
      profile: "fix",
      cwd: "../api",
      allow: "profile",
      prompt: "Do it",
    });
  });

  it("takes what was piped in as the prompt, or after it", () => {
    expect(parseRun([], "from a pipe\n")).toMatchObject({ ok: true, prompt: "from a pipe\n" });
    expect(parseRun(["Explain", "this"], "fn main() {}\n")).toMatchObject({ prompt: "Explain this\n\nfn main() {}\n" });
  });

  it("takes everything after -- as the prompt", () => {
    expect(parseRun(["--", "--profile", "is", "a", "flag"], undefined)).toMatchObject({ ok: true, prompt: "--profile is a flag" });
  });

  it("says what is wrong", () => {
    expect(parseRun([], undefined)).toMatchObject({ ok: false, why: "There is no prompt." });
    expect(parseRun(["--profile"], undefined)).toMatchObject({ ok: false, why: "--profile needs a value." });
    expect(parseRun(["--fast", "hello"], undefined)).toMatchObject({ ok: false, why: "--fast is not an option of this command." });
    expect(parseRun(["--help"], undefined)).toMatchObject({ ok: false, help: true });
  });

  it("reads a folder a shell gave as an address as a path", () => {
    expect(folderOf("file://Host/C:/Users/me/My%20code")).toBe("C:\\Users\\me\\My code");
    expect(folderOf("file:///C:/")).toBe("C:\\");
    expect(folderOf("file://box/home/me/src")).toBe("/home/me/src");
    expect(folderOf("C:\\src")).toBe("C:\\src");
    expect(folderOf("/home/me")).toBe("/home/me");
  });

  it("reads a folder from the folder it was typed in", () => {
    expect(folderFrom("C:\\src\\app", undefined)).toBe("C:\\src\\app");
    expect(folderFrom("C:\\src\\app", "api")).toBe("C:\\src\\app\\api");
    expect(folderFrom("/src/app", "../api")).toBe("/src/app/../api");
    expect(folderFrom("/src/app", "/tmp")).toBe("/tmp");
    expect(folderFrom("C:\\src", "D:\\other")).toBe("D:\\other");
  });
});

describe("the command behind `lume agent run`", () => {
  /** Calls the command the way the application does, until it gives a code. */
  async function typed(all: Runs, argv: string[], stdin?: string): Promise<{ out: string; err: string; code: number; calls: number }> {
    let out = "";
    let err = "";
    let step: VerbStep = await runVerb(all, { argv, cwd, ...(stdin !== undefined ? { stdin } : {}) });
    for (let calls = 1; ; calls += 1) {
      out += step.out ?? "";
      err += step.err ?? "";
      if (step.next === undefined) return { out, err, code: step.code ?? 0, calls };
      // What is handed back and forth is plain data.
      step = await runVerb(all, { next: JSON.parse(JSON.stringify(step.next)) });
    }
  }

  it("prints the answer as it comes, ends its last line, and exits 0", async () => {
    const done = await typed(runs(), ["--profile", "quick", "a", "short", "one"]);
    expect(done).toMatchObject({ out: "A short answer, as asked.\n", err: "", code: 0 });
    expect(done.calls).toBeGreaterThan(1);
  });

  it("takes the prompt from what was piped in", async () => {
    expect((await typed(runs(), [], "a short one\n")).out).toBe("A short answer, as asked.\n");
  });

  it("says how it is used, with code 2, when there is no prompt", async () => {
    const none = await typed(runs(), ["--profile", "quick"]);
    expect(none.code).toBe(2);
    expect(none.err).toContain("There is no prompt.");
    expect(none.err).toContain(RUN_USAGE);
    expect(none.out).toBe("");
  });

  it("says why a run did not start, with code 1", async () => {
    const none = await typed(runs(), ["--profile", "nobody", "hello"]);
    expect(none).toMatchObject({ code: 1, out: "" });
    expect(none.err).toBe("lume agent run: There is no profile called nobody.\n");
  });

  it("says why a run failed, after what it printed, with code 1", async () => {
    const failed = await typed(runs(), ["--profile", "quick", "fail", "now"]);
    expect(failed.code).toBe(1);
    expect(failed.out).toBe("Starting, and then\n");
    expect(failed.err).toContain("program ended with code 3");
  });

  it("stops the run when the caller leaves, with code 130", async () => {
    const all = runs();
    const first = await runVerb(all, { argv: ["--profile", "quick", "count", "slow"], cwd });
    const second = await runVerb(all, { next: first.next });
    expect(second.out).toContain("Counting slowly.");
    const left = await runVerb(all, { next: second.next, cancel: true });
    expect(left.code).toBe(130);
    expect(left.next).toBeUndefined();
    expect(all.live).toBe(0);
  });

  it("leaves edits to the profile only when asked to", async () => {
    const asked = await typed(runs(), ["--profile", "auto", "--allow-edits", "fix the rounding"]);
    expect(asked.out).toContain("rounds once per invoice");
    const unasked = await typed(runs(), ["--profile", "auto", "fix the rounding"]);
    expect(unasked.out).toBe("Left as it was. Tell me what to do instead.\n");
  });
});

describe("the lines of `lume agent list`", () => {
  it("are one for each profile and agent, in columns", () => {
    expect(
      listLines([
        { kind: "profile", id: "code-review", agent: "claude", name: "Code review", state: "ready" },
        { kind: "agent", id: "claude", name: "Claude Code", state: "ready" },
        { kind: "agent", id: "codex", name: "Codex", state: "limited" },
        { kind: "agent", id: "pi", name: "Pi", state: "off" },
      ]),
    ).toBe(
      [
        "profile  code-review  claude  ready          Code review",
        "agent    claude       -       ready          Claude Code",
        "agent    codex        -       terminal-only  Codex",
        "agent    pi           -       off            Pi",
        "",
      ].join("\n"),
    );
    expect(listLines([])).toBe("");
  });
});
