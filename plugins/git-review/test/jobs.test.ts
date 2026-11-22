import { describe, expect, it } from "vitest";

import { type Call, JobFailure, offLine, runJob, startJob, stepJob } from "../src/host/jobs.ts";
import {
  capLog,
  capPatch,
  commitPrompt,
  PATCH_MAX,
  pullPrompt,
  reviewPrompt,
  splitAnswer,
  tidyMessage,
} from "../src/host/prompts.ts";
import { checkRange, forLog, isSingle, parseReview } from "../src/host/range.ts";
import { canOpen, compareUrl, LINK_MAX, parseRemote } from "../src/host/remote.ts";
import { fromTargets } from "../src/host/recipients.ts";
import { FAILURES } from "../src/shared.ts";

/** A failure as a service gives it: an error with a code. */
function coded(code: string, message = code): Error {
  return Object.assign(new Error(message), { code });
}

/** An agents plugin that answers a run with the steps it is given, in turn. */
function agents(steps: readonly Record<string, unknown>[]) {
  const calls: { name: string; args: Record<string, unknown> }[] = [];
  let at = 0;
  const call: Call = async (name, args) => {
    calls.push({ name, args });
    if (name === "run") return { ticket: "r1", agent: "claude" };
    if (args["cancel"] === true) return { state: "cancelled", text: "", at: args["after"] };
    const step = steps[Math.min(at, steps.length - 1)];
    at += 1;
    return step;
  };
  return { call, calls };
}

describe("patches and prompts", () => {
  it("leaves a short patch as it is", () => {
    expect(capPatch("a\nb\n")).toEqual({ text: "a\nb\n", cut: false });
  });

  it("cuts a long patch at the end of a line", () => {
    const patch = `${"x".repeat(60)}\n`.repeat(100);
    const capped = capPatch(patch, 200);
    expect(capped.cut).toBe(true);
    expect(capped.text.length).toBeLessThanOrEqual(200);
    expect(capped.text.endsWith("\n")).toBe(true);
    expect(capped.text.length % 61).toBe(0);
  });

  it("cuts a patch of one endless line where it must", () => {
    expect(capPatch("y".repeat(500), 100).text).toHaveLength(100);
  });

  it("says in the prompt that the patch was cut, and keeps the list of files whole", () => {
    const stat = " src/a.ts | 2 +-\n 1 file changed";
    const prompt = commitPrompt({ stat, patch: `${"+line\n".repeat(PATCH_MAX)}` }, ["fix: one"]);
    expect(prompt).toContain(stat);
    expect(prompt).toContain("The patch was cut here");
    expect(prompt).toContain("  fix: one");
    expect(prompt.trimEnd().endsWith("no quotation marks.")).toBe(true);
    expect(prompt.length).toBeLessThan(PATCH_MAX + 4000);
  });

  it("says so too when git gave only the beginning", () => {
    expect(commitPrompt({ stat: "s", patch: "p", cut: true }, [])).toContain("The patch was cut");
    expect(commitPrompt({ stat: "s", patch: "p" }, [])).not.toContain("The patch was cut");
    expect(commitPrompt({ stat: "s", patch: "p" }, [])).not.toContain("Recent commits");
  });

  it("names both branches of a pull request and asks for a title first", () => {
    const prompt = pullPrompt("fix/tax", "main", "- abc123 Round once", { stat: "s", patch: "p" });
    expect(prompt).toContain('"fix/tax" into "main"');
    expect(prompt).toContain("- abc123 Round once");
    expect(prompt).toContain("the first line is the title");
  });

  it("names new files in a review and leaves the commits out when there are none", () => {
    const prompt = reviewPrompt("the changes that are not committed yet", "", { stat: "s", patch: "p" }, [
      "src/new.ts",
    ]);
    expect(prompt).toContain("  src/new.ts");
    expect(prompt).not.toContain("Commits:");
  });

  it("shortens a long list of commits", () => {
    const log = "- abc subject\n".repeat(5000);
    expect(capLog(log, 1000).length).toBeLessThan(1100);
    expect(capLog(log, 1000)).toContain("more commits are not listed");
  });
});

describe("what is made of an answer", () => {
  it("takes the first line as the title and the rest as the description", () => {
    expect(splitAnswer("Round tax once\n\nSums the lines first.\n\n- one\n- two\n")).toEqual({
      title: "Round tax once",
      body: "Sums the lines first.\n\n- one\n- two",
    });
  });

  it("undresses a title", () => {
    expect(splitAnswer("# Round tax once\n\nBody").title).toBe("Round tax once");
    expect(splitAnswer("Title: Round tax once\n\nBody").title).toBe("Round tax once");
    expect(splitAnswer('"Round tax once"\n\nBody').title).toBe("Round tax once");
    expect(splitAnswer("**Round tax once**\n\nBody").title).toBe("Round tax once");
    expect(splitAnswer("\n\n```\nRound tax once\n\nBody\n```\n")).toEqual({
      title: "Round tax once",
      body: "Body",
    });
  });

  it("gives a title alone, and nothing for nothing", () => {
    expect(splitAnswer("Only a title")).toEqual({ title: "Only a title", body: "" });
    expect(splitAnswer("  \n ")).toEqual({ title: "", body: "" });
  });

  it("takes a commit message out of its fence", () => {
    expect(tidyMessage("```text\nfix: round once  \n\nWhy.\n```")).toBe("fix: round once\n\nWhy.");
    expect(tidyMessage("  fix: round once\n")).toBe("fix: round once");
    // A fence inside the message is part of it.
    expect(tidyMessage("fix: x\n\n```\ncode\n```")).toBe("fix: x\n\n```\ncode\n```");
  });
});

describe("a remote's address", () => {
  it("reads the forms git takes", () => {
    const acme = { host: "github.com", owner: "acme", repo: "api" };
    expect(parseRemote("https://github.com/acme/api.git")).toEqual(acme);
    expect(parseRemote("https://github.com/acme/api")).toEqual(acme);
    expect(parseRemote("https://someone@github.com/acme/api.git\n")).toEqual(acme);
    expect(parseRemote("git@github.com:acme/api.git")).toEqual(acme);
    expect(parseRemote("ssh://git@github.com/acme/api.git")).toEqual(acme);
    expect(parseRemote("ssh://git@GitHub.com:22/acme/api")).toEqual(acme);
    expect(parseRemote("git@gitlab.com:group/sub/api.git")).toEqual({
      host: "gitlab.com",
      owner: "group/sub",
      repo: "api",
    });
  });

  it("is none for a folder or a half address", () => {
    expect(parseRemote("C:/Code/api.git")).toBeNull();
    expect(parseRemote("D:\\Code\\api")).toBeNull();
    expect(parseRemote("/srv/git/api.git")).toBeNull();
    expect(parseRemote("../api")).toBeNull();
    expect(parseRemote("https://github.com/acme")).toBeNull();
    expect(parseRemote("")).toBeNull();
  });

  it("knows the page for GitHub only", () => {
    expect(canOpen(parseRemote("git@github.com:acme/api.git"))).toBe(true);
    expect(canOpen(parseRemote("git@gitlab.com:acme/api.git"))).toBe(false);
    expect(canOpen(null)).toBe(false);
  });
});

describe("the page a pull request is made on", () => {
  const remote = { host: "github.com", owner: "acme", repo: "api" };

  it("carries the title and the description when they fit", () => {
    const page = compareUrl(remote, "main", "fix/tax rounding", "Round & sum", "Why: a cent.\n");
    expect(page.carried).toBe("all");
    expect(page.url).toBe(
      "https://github.com/acme/api/compare/main...fix/tax%20rounding?expand=1&title=Round%20%26%20sum&body=Why%3A%20a%20cent.%0A",
    );
  });

  it("carries the title alone when the description is too long", () => {
    const page = compareUrl(remote, "main", "fix", "Round once", "x".repeat(LINK_MAX));
    expect(page.carried).toBe("title");
    expect(page.url.endsWith("&title=Round%20once")).toBe(true);
    expect(page.url.length).toBeLessThanOrEqual(LINK_MAX);
  });

  it("carries neither when even the title is too long", () => {
    const page = compareUrl(remote, "main", "fix", "t".repeat(LINK_MAX), "body");
    expect(page).toEqual({
      url: "https://github.com/acme/api/compare/main...fix?expand=1",
      carried: "none",
    });
  });

  it("counts what the address is after encoding", () => {
    // Each of these letters is six bytes in an address.
    const body = "é".repeat(400);
    expect(compareUrl(remote, "main", "fix", "T", body).carried).toBe("title");
    expect(compareUrl(remote, "main", "fix", "T", "é".repeat(300)).carried).toBe("all");
  });

  it("is the bare page with nothing written", () => {
    expect(compareUrl(remote, "main", "fix", "", "").url).toBe(
      "https://github.com/acme/api/compare/main...fix?expand=1",
    );
  });
});

describe("what is typed after lume review", () => {
  it("takes a range and a profile in any order", () => {
    expect(parseReview(["main...HEAD"])).toEqual({ ok: true, range: "main...HEAD" });
    expect(parseReview(["--profile", "fast", "HEAD~3.."])).toEqual({
      ok: true,
      profile: "fast",
      range: "HEAD~3..",
    });
    expect(parseReview(["abc123", "-p", "fast"])).toEqual({ ok: true, profile: "fast", range: "abc123" });
    expect(parseReview(["--profile=fast"])).toEqual({ ok: true, profile: "fast" });
    expect(parseReview([])).toEqual({ ok: true });
  });

  it("asks for help", () => {
    expect(parseReview(["-h"])).toMatchObject({ ok: false, help: true });
    expect(parseReview(["main", "--help"])).toMatchObject({ ok: false, help: true });
  });

  it("turns away what is no option, a profile without a name, and a second range", () => {
    expect(parseReview(["--output=x"])).toMatchObject({ ok: false, help: false });
    expect(parseReview(["--profile"])).toMatchObject({ ok: false, help: false });
    expect(parseReview(["main", "dev"])).toMatchObject({ ok: false, help: false });
  });

  it("never lets a range look like an option to git", () => {
    expect(parseReview(["--", "--output=/tmp/x"])).toMatchObject({ ok: false, help: false });
    expect(parseReview(["--", "-p"])).toMatchObject({ ok: false, help: false });
    expect(checkRange("--upload-pack=x")).not.toBeNull();
    expect(checkRange("main HEAD")).not.toBeNull();
    expect(checkRange("main\nHEAD")).not.toBeNull();
    expect(checkRange("")).not.toBeNull();
    expect(checkRange("a".repeat(300))).not.toBeNull();
    expect(checkRange("main...HEAD")).toBeNull();
    expect(checkRange("HEAD~3..")).toBeNull();
    expect(checkRange("v1.0^{commit}")).toBeNull();
    expect(checkRange("@{upstream}...HEAD")).toBeNull();
  });

  it("tells one commit from a range, and writes a range for the log", () => {
    expect(isSingle("abc123")).toBe(true);
    expect(isSingle("main..HEAD")).toBe(false);
    expect(forLog("main...HEAD")).toBe("main..HEAD");
    expect(forLog("main..HEAD")).toBe("main..HEAD");
  });
});

describe("a run", () => {
  it("is started for the job, declining what the agent asks leave for", async () => {
    const { call, calls } = agents([{ state: "done", text: "fix: x", at: 6 }]);
    const ran = await runJob(call, "commit", "the prompt", "D:/Code/acme");
    expect(ran).toEqual({ text: "fix: x", stopped: false });
    expect(calls[0]).toEqual({
      name: "run",
      args: { job: "commit", prompt: "the prompt", cwd: "D:/Code/acme", allow: "deny" },
    });
    expect(calls[1]).toEqual({ name: "result", args: { ticket: "r1", after: 0 } });
  });

  it("names a profile when one is given", async () => {
    const { call, calls } = agents([{ state: "done", text: "", at: 0 }]);
    await startJob(call, "review", "p", "/src", "careful");
    expect(calls[0]?.args).toMatchObject({ job: "review", profile: "careful" });
  });

  it("gathers the pieces, asking each time from where the last ended", async () => {
    const { call, calls } = agents([
      { state: "running", text: "fix: ", at: 5 },
      { state: "running", text: "", at: 5 },
      { state: "done", text: "round once", at: 15, stop: "end_turn" },
    ]);
    const pieces: string[] = [];
    let ticket = "";
    const ran = await runJob(call, "commit", "p", "/src", {
      onText: (text) => pieces.push(text),
      onTicket: (given) => {
        ticket = given;
      },
    });
    expect(ran).toEqual({ text: "fix: round once", stopped: false, stop: "end_turn" });
    expect(pieces).toEqual(["fix: ", "round once"]);
    expect(ticket).toBe("r1");
    expect(calls.slice(1).map((one) => one.args["after"])).toEqual([0, 5, 5]);
  });

  it("stops when asked, and gives what had come", async () => {
    const { call, calls } = agents([{ state: "running", text: "fix: ", at: 5 }]);
    let asked = 0;
    const ran = await runJob(call, "commit", "p", "/src", { cancelled: () => asked++ > 0 });
    expect(ran).toEqual({ text: "fix: ", stopped: true });
    expect(calls.at(-1)?.args).toEqual({ ticket: "r1", after: 5, cancel: true });
  });

  it("says which setting to change when the job has no profile", async () => {
    const call: Call = async () => {
      throw coded("agents.job-off", "no profile");
    };
    const failed = await runJob(call, "pr", "p", "/src").catch((error: unknown) => error);
    expect(failed).toBeInstanceOf(JobFailure);
    expect(failed).toMatchObject({
      code: FAILURES.jobOff,
      message: "No profile is set for PR descriptions. Choose one in Coding agents settings.",
      data: { job: "pr" },
    });
    expect(offLine("commit")).toContain("Commit messages");
    expect(offLine("review")).toContain("Git review");
  });

  it("says the add-on is missing when its service is", async () => {
    const call: Call = async () => {
      throw coded("not_found");
    };
    await expect(startJob(call, "commit", "p", "/src")).rejects.toMatchObject({
      code: FAILURES.noAgent,
    });
  });

  it("passes on what else the add-on says went wrong", async () => {
    const call: Call = async () => {
      throw coded("agents.not-installed", "Claude Code is not installed.");
    };
    await expect(startJob(call, "commit", "p", "/src")).rejects.toMatchObject({
      code: FAILURES.failed,
      message: "Claude Code is not installed.",
    });
  });

  it("fails with the agent's own words when the run does", async () => {
    const { call } = agents([{ state: "failed", text: "", at: 0, message: "Sign in first." }]);
    await expect(runJob(call, "commit", "p", "/src")).rejects.toMatchObject({
      code: FAILURES.failed,
      message: "Sign in first.",
    });
  });

  it("fails when no ticket comes back", async () => {
    const call: Call = async () => ({});
    await expect(startJob(call, "commit", "p", "/src")).rejects.toBeInstanceOf(JobFailure);
  });

  it("reads a step with care", async () => {
    const call: Call = async () => ({ state: "odd", text: 5 });
    expect(await stepJob(call, "review", "r1", 7)).toEqual({ state: "running", text: "", at: 7 });
  });
});

describe("the jobs the agents plugin tells of", () => {
  it("keeps each that has a profile", () => {
    const reach = fromTargets({
      jobs: {
        review: { profile: "careful", label: "Careful" },
        commit: { profile: "fast" },
        pr: { label: "No profile" },
        sessions: { profile: "x", label: "X" },
      },
    });
    expect(reach.jobs).toEqual({
      review: { profile: "careful", label: "Careful" },
      commit: { profile: "fast", label: "fast" },
    });
  });
});
