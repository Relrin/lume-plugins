import { describe, expect, it } from "vitest";

import { type AgentSession, inRepository, sourcesOf, subKey } from "../src/host/sources.ts";
import { DISPLAY_DEFAULT, type FileEntry, markKey, type Snapshot, type Source } from "../src/shared.ts";
import { openIn, stepSource, waiting } from "../src/view/model.ts";

const ROOT = "C:/code/acme";

const claude: AgentSession = {
  key: "c1",
  agent: "claude",
  label: "Claude Code",
  title: "Fix regional tax rounding",
  state: "done",
  cwd: "C:\\code\\acme",
  touched: [
    "C:\\code\\acme\\src\\billing\\tax.rs",
    "C:\\code\\acme\\src\\billing\\invoice.rs",
    "C:\\code\\acme\\tests\\invoice_4471.rs",
    "C:\\code\\acme\\api\\schema\\openapi.yaml",
    "C:\\elsewhere\\notes.md",
  ],
  subs: [
    { key: "t1", title: "Audit billing tests", state: "done", touched: ["C:\\code\\acme\\tests\\invoice_4471.rs"] },
    { key: "t2", title: "Update API schema", state: "work", touched: ["c:/Code/Acme/api/schema/openapi.yaml"] },
    { key: "t3", title: "Read only", state: "done", touched: [] },
  ],
};

const docs: AgentSession = {
  key: "c2",
  agent: "codex",
  label: "Codex",
  title: "Write rate-limit docs",
  state: "idle",
  cwd: "C:\\code\\acme\\docs",
  touched: ["rate-limits.md", "../src/billing/tax.rs"],
};

const changed = [
  "src/billing/tax.rs",
  "src/billing/invoice.rs",
  "tests/invoice_4471.rs",
  "api/schema/openapi.yaml",
  "docs/rate-limits.md",
  "Cargo.lock",
];

describe("a changed path", () => {
  it("is made a path of the repository, from either slash, a drive in either case, or the session's folder", () => {
    expect(inRepository(ROOT, "C:\\code\\acme\\src\\a.rs")).toBe("src/a.rs");
    expect(inRepository(ROOT, "c:/CODE/acme/src/a.rs")).toBe("src/a.rs");
    expect(inRepository(ROOT, "a.md", "C:\\code\\acme\\docs")).toBe("docs/a.md");
    expect(inRepository(ROOT, "../src/x.rs", "C:\\code\\acme\\docs")).toBe("src/x.rs");
    expect(inRepository(ROOT, "C:/code/acme-limits/a.rs")).toBeNull();
    expect(inRepository(ROOT, "../../etc/passwd", "C:/code/acme")).toBeNull();
    expect(inRepository("/home/me/proj", "/home/me/proj/x")).toBe("x");
    expect(inRepository("/home/me/proj", "/home/Me/proj/x")).toBeNull();
  });
});

describe("the sources of a repository's changes", () => {
  const found = sourcesOf({ root: ROOT }, changed, [claude, docs]);

  it("give a subagent's files to it, not to the session that started it", () => {
    expect(found.map((one) => [one.key, one.files])).toEqual([
      ["c1", ["src/billing/tax.rs", "src/billing/invoice.rs"]],
      [subKey("c1", "t1"), ["tests/invoice_4471.rs"]],
      [subKey("c1", "t2"), ["api/schema/openapi.yaml"]],
      ["c2", ["docs/rate-limits.md", "src/billing/tax.rs"]],
    ]);
    expect(found[1]).toMatchObject({ session: "c1", sub: "t1", title: "Audit billing tests", label: "Claude Code" });
  });

  it("count a file several sessions changed for each, and leave out files no session changed", () => {
    expect(found.filter((one) => one.files.includes("src/billing/tax.rs")).map((one) => one.key)).toEqual(["c1", "c2"]);
    expect(found.some((one) => one.files.includes("Cargo.lock"))).toBe(false);
  });

  it("leave out what was changed and is not changed now, and sessions of other machines", () => {
    expect(sourcesOf({ root: ROOT }, ["Cargo.lock"], [claude])).toEqual([]);
    const there = { ...claude, place: { machine: "wsl:Ubuntu", folder: "/home/me/acme" } };
    expect(sourcesOf({ root: ROOT }, changed, [there])).toEqual([]);
    const remote = { ...claude, touched: ["/home/me/acme/src/billing/tax.rs"], subs: [], place: { machine: "wsl:Ubuntu", folder: "/home/me/acme" } };
    expect(sourcesOf({ machine: "wsl:Ubuntu", root: "/home/me/acme" }, changed, [remote]).map((one) => one.key)).toEqual(["c1"]);
  });
});

function entry(path: string, more: Partial<FileEntry> = {}): FileEntry {
  return { path, status: "M", staged: false, untracked: false, conflicted: false, added: 1, removed: 0, binary: false, ...more };
}

function snapshot(sources: Source[], filter: string | null, marks: Snapshot["marks"] = {}, hunks: Snapshot["hunks"] = {}): Snapshot {
  return {
    revision: 1,
    tree: 1,
    repository: null,
    problem: null,
    repositories: [],
    blocked: [],
    files: [entry("a.rs"), entry("b.rs"), entry("c.rs"), entry("new.rs", { status: "?", untracked: true })],
    stashes: [],
    marks,
    hunks,
    notes: [],
    sessions: [],
    starts: [],
    jobs: {} as Snapshot["jobs"],
    canSend: false,
    display: DISPLAY_DEFAULT,
    shown: { kind: "none" },
    sources,
    filter,
  };
}

const source = (key: string, files: string[]): Source => ({ key, session: key, title: key, label: "Claude Code", state: "done", files });

describe("stepping through sessions", () => {
  const sources = [source("s1", ["a.rs"]), source("s2", ["b.rs", "new.rs"]), source("s3", ["new.rs"]), source("s4", ["c.rs"])];
  const accepted = { [markKey("b.rs", false)]: { h1: "accepted" as const } };

  it("counts what is left to review, never an untracked file", () => {
    const snap = snapshot(sources, null, accepted, { [markKey("b.rs", false)]: 1 });
    expect(sources.map((one) => openIn(snap, one))).toEqual([1, 0, 0, 1]);
    expect(waiting(snap).map((one) => one.key)).toEqual(["s1", "s4"]);
  });

  it("goes round the sessions that wait, from the one on show", () => {
    const hunks = { [markKey("b.rs", false)]: 1 };
    expect(stepSource(snapshot(sources, null, accepted, hunks), 1)?.key).toBe("s1");
    expect(stepSource(snapshot(sources, null, accepted, hunks), -1)?.key).toBe("s4");
    expect(stepSource(snapshot(sources, "s1", accepted, hunks), 1)?.key).toBe("s4");
    expect(stepSource(snapshot(sources, "s4", accepted, hunks), 1)?.key).toBe("s1");
    // A reviewed session on show steps on to the next that waits.
    expect(stepSource(snapshot(sources, "s2", accepted, hunks), 1)?.key).toBe("s4");
    expect(stepSource(snapshot([source("s1", ["a.rs"])], "s1"), 1)).toBeNull();
  });
});
