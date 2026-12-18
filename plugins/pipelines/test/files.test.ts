// Reading and writing the notes: on this machine through the application's files, on
// another through `sh` there, a file's text going over as arguments in pieces.
import { afterEach, describe, expect, it, vi } from "vitest";

import { base64, pieces, readHome, utf8, writeHome } from "../src/host/files.ts";

class LumeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

interface Ran {
  readonly script: string;
  readonly args: readonly string[];
  readonly machine: string | undefined;
}

/** Enough of `lume` for the files: what was run and written is kept to look at. */
function stand(answer: (ran: Ran) => { code: number; stdout?: string; stderr?: string } = () => ({ code: 0 })) {
  const ran: Ran[] = [];
  const written = new Map<string, string>();
  const read = vi.fn(async (path: string) => {
    const text = written.get(path);
    if (text === undefined) throw new LumeError("not_found", "no such file");
    return text;
  });
  vi.stubGlobal("lume", {
    LumeError,
    fs: { read, write: async (path: string, text: string) => void written.set(path, text) },
    process: {
      run: async (_program: string, args: string[], options: { machine?: string }) => {
        const one = { script: args[1] ?? "", args: args.slice(3), machine: options.machine };
        ran.push(one);
        return { stdout: "", stderr: "", ...answer(one) };
      },
    },
  });
  return { ran, written };
}

afterEach(() => vi.unstubAllGlobals());

describe("text as base64", () => {
  it.each(["", "a", "ab", "abc", "Handoff: résumé → 日本語 🚀"])("is what Node makes of %j", (text) => {
    expect(base64(utf8(text))).toBe(Buffer.from(text, "utf8").toString("base64"));
  });

  it("goes in pieces that each decode by themselves and join to the whole", () => {
    const text = "é".repeat(9000);
    const parts = pieces(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(Buffer.concat(parts.map((part) => Buffer.from(part, "base64"))).toString("utf8")).toBe(text);
    for (const part of parts) expect(part.length).toBeLessThanOrEqual(8000);
  });
});

describe("on this machine", () => {
  it("reads and writes beneath the home folder", async () => {
    const { written } = stand();
    await writeHome(undefined, ".lume/handoffs/r/a.in.md", "hello");
    expect(written.get("${home}/.lume/handoffs/r/a.in.md")).toBe("hello");
    expect(await readHome(undefined, ".lume/handoffs/r/a.in.md")).toBe("hello");
  });

  it("takes a note that is not written yet as none, not as a failure", async () => {
    stand();
    expect(await readHome(undefined, ".lume/handoffs/r/a.md")).toBeNull();
  });
});

describe("on another machine", () => {
  it("reads with the shell there, the path given as an argument and never in the script", async () => {
    const { ran } = stand(() => ({ code: 0, stdout: "## What changed\n" }));
    expect(await readHome("wsl:Ubuntu", ".lume/handoffs/r/a.md")).toBe("## What changed\n");
    expect(ran).toHaveLength(1);
    expect(ran[0]?.machine).toBe("wsl:Ubuntu");
    expect(ran[0]?.args).toEqual([".lume/handoffs/r/a.md"]);
    expect(ran[0]?.script).not.toContain("handoffs");
  });

  it("takes a file that is not there as none", async () => {
    stand();
    expect(await readHome("wsl:Ubuntu", ".lume/handoffs/r/a.md")).toBeNull();
  });

  it("makes the folder, then writes the text piece by piece", async () => {
    const { ran } = stand();
    const text = "x".repeat(13_000);
    await writeHome("ssh:build", ".lume/handoffs/r/b.in.md", text);
    expect(ran[0]?.script).toContain("mkdir -p");
    const sent = ran.slice(1);
    expect(sent.length).toBe(3);
    expect(sent.every((one) => one.script.includes("base64 -d >>") && one.args[0] === ".lume/handoffs/r/b.in.md")).toBe(true);
    expect(Buffer.concat(sent.map((one) => Buffer.from(one.args[1] ?? "", "base64"))).toString("utf8")).toBe(text);
  });

  it("fails with what the shell said when it could not", async () => {
    stand(() => ({ code: 1, stderr: "mkdir: Permission denied\n" }));
    await expect(writeHome("ssh:build", "x.md", "t")).rejects.toThrow("mkdir: Permission denied");
  });
});
