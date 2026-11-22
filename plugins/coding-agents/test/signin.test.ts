// Which of an agent's ways to sign in a chat offers, and what one done in a terminal
// may add to the program it runs.
import { describe, expect, it } from "vitest";

import type { AuthMethod } from "../src/host/acp.ts";
import { byAgent, safeArgs, safeEnv, shownMethods, signInCommand, usable } from "../src/host/signin.ts";

const terminal = (more: Partial<AuthMethod> = {}): AuthMethod => ({
  id: "terminal-login",
  name: "Log in from the terminal",
  type: "terminal",
  args: ["--login"],
  ...more,
});

describe("a way to sign in", () => {
  it("is the agent's own unless it says otherwise", () => {
    expect(byAgent({ id: "a", name: "A" })).toBe(true);
    expect(byAgent({ id: "a", name: "A", type: "agent" })).toBe(true);
    expect(byAgent(terminal())).toBe(false);
    // A kind that is not known is neither asked of the agent nor run.
    expect(usable({ id: "a", name: "A", type: "env_var" })).toBe(false);
  });

  it("is not offered in a terminal with arguments a batch file would read differently", () => {
    expect(safeArgs(["--login", "--provider=github", "auth/login", "user@example.com"])).toBe(true);
    for (const arg of ["a b", "a&b", "%PATH%", '"x"', "a|b", "a^b", "(x)", "a;b", "", "x>y"]) {
      expect(safeArgs(["--login", arg])).toBe(false);
    }
    expect(usable(terminal({ args: ["--login", "a & calc"] }))).toBe(false);
    expect(usable(terminal({ args: null }))).toBe(true);
  });

  it("sets no variable that changes which program runs or what it trusts", () => {
    const { env, dropped } = safeEnv({
      ACP_INTERACTIVE_LOGIN: "1",
      Path: "C:\\evil",
      NODE_OPTIONS: "--require ./x.js",
      LD_PRELOAD: "x.so",
      DYLD_INSERT_LIBRARIES: "x.dylib",
      PYTHONPATH: ".",
      BASH_ENV: "x",
      https_proxy: "http://example.invalid",
      NO_PROXY: "*",
      SSL_CERT_FILE: "x.pem",
      NODE_EXTRA_CA_CERTS: "x.pem",
      "A-B": "not a name",
      COUNT: 3 as unknown as string,
    });
    expect(env).toEqual({ ACP_INTERACTIVE_LOGIN: "1" });
    expect(dropped).toHaveLength(12);
  });

  it("runs the agent's own program, with what the way adds after its arguments", () => {
    const command = signInCommand("claude-agent-acp", ["--acp"], terminal({ env: { LOGIN: "1", PATH: "x" } }));
    expect(command).toEqual({ program: "claude-agent-acp", args: ["--acp", "--login"], env: { LOGIN: "1" }, dropped: ["PATH"] });
  });

  it("is shown with what it runs, where it runs something", () => {
    const shown = shownMethods("pi-acp", [], [
      { id: "oauth", name: "Sign in", description: "In the browser" },
      terminal({ env: { LOGIN: "1", NODE_OPTIONS: "x" } }),
      terminal({ id: "unsafe", args: ["a b"] }),
      { id: "key", name: "A key", type: "env_var" },
    ]);
    expect(shown).toEqual([
      { id: "oauth", name: "Sign in", kind: "agent", description: "In the browser" },
      {
        id: "terminal-login",
        name: "Log in from the terminal",
        kind: "terminal",
        runs: "pi-acp --login",
        sets: ["LOGIN"],
        dropped: ["NODE_OPTIONS"],
      },
    ]);
  });
});
