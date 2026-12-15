import { describe, expect, it } from "vitest";

import {
  type AgentIn,
  build,
  freeName,
  type HostIn,
  tileOf,
  letterOf,
  metaOf,
  placesOf,
  stateOf,
  programName,
  settingsOf,
  TINTS,
  tintOf,
  type Told,
} from "../src/model.ts";

const local: HostIn = { id: "local", kind: "local", label: "This PC", state: "connected" };
const rex: HostIn = {
  id: "rex:devbox:7300",
  kind: "rex",
  label: "devbox-01",
  state: "connected",
  latencyMs: 12,
  sessions: [
    { id: "s1", name: "infra", shown: false },
    { id: "s2", name: "ml-train", shown: true },
  ],
};

function told(change: Partial<Told> = {}): Told {
  return {
    hosts: [local, rex],
    workspaces: [
      { name: "acme-api", open: true, holds: true, current: false },
      { name: "notes", open: false, holds: false, current: false },
      { name: "web", open: true, holds: false, current: true },
    ],
    sessions: [
      { session: "1", program: "zsh", exited: false, pane: "p1", workspace: "acme-api" },
      { session: "2", program: "pwsh", exited: false, pane: "p2", workspace: "web", title: "  cargo test " },
      { session: "3", program: "bash", exited: true, pane: "p3", workspace: "web" },
      { session: "4", program: "bash", exited: false, pane: "p4", workspace: "web", place: { label: "Ubuntu" } },
      { session: "5", program: "zsh", exited: false },
    ],
    focus: null,
    panes: [],
    agents: null,
    git: null,
    ...change,
  };
}

const chat: AgentIn = {
  key: "c1",
  pane: "chat-pane",
  kind: "chat",
  agent: "claude",
  label: "Claude Code",
  title: "Fix regional tax rounding",
  state: "wait",
  since: 500,
  subs: [{ key: "t:a", title: "Audit billing tests", state: "work", since: 400 }],
};

describe("agents", () => {
  it("go under the workspace of their pane, what needs the user first", () => {
    const [pc] = build(
      told({
        panes: [{ pane: "chat-pane", workspace: "acme-api" }],
        agents: [chat, { ...chat, key: "c2", pane: "p1", title: "", state: "done", since: 900, subs: [] }],
      }),
    );
    const acme = pc!.spaces.find((space) => space.name === "acme-api")!;
    expect(acme.items.map((item) => `${item.type}:${item.key}:${item.state}`)).toEqual([
      "agent:c1:wait",
      "agent:c2:done",
      "term:1:idle",
    ]);
    expect(acme.items[0]).toMatchObject({ tile: "claude", kindLabel: "Claude Code", since: 500, subs: [{ title: "Audit billing tests" }] });
    // An agent with no title is called by its name, and one titled with a path by its program.
    expect(acme.items[1]!.title).toBe("Claude Code");
    const [named] = build(
      told({ panes: [{ pane: "chat-pane", workspace: "acme-api" }], agents: [{ ...chat, title: "C:\\Users\\me\\bin\\claude.exe" }] }),
    );
    expect(named!.spaces.find((space) => space.name === "acme-api")!.items[0]!.title).toBe("claude");
  });

  it("take the place of the terminal they run in", () => {
    const [pc] = build(
      told({ agents: [{ ...chat, key: "term:1", kind: "terminal", pane: "p1", session: "1", state: "work" }] }),
    );
    const acme = pc!.spaces.find((space) => space.name === "acme-api")!;
    expect(acme.items.map((item) => `${item.type}:${item.key}`)).toEqual(["agent:term:1"]);
  });

  it("in a server's layout go under its session on show", () => {
    const hosts = build(told({ agents: [{ ...chat, pane: "on-server" }] }));
    expect(hosts[1]!.spaces.map((space) => space.items.map((item) => item.key))).toEqual([[], ["c1"]]);
  });

  it("are marked by the agent, or as a local model, or by the agent's first letter", () => {
    expect(tileOf({ agent: "claude", label: "Claude Code" })).toEqual({ tile: "claude", kindLabel: "Claude Code" });
    expect(tileOf({ agent: "codex", label: "Codex" })).toEqual({ tile: "codex", kindLabel: "Codex" });
    expect(tileOf({ agent: "qwen", label: "Qwen Code" })).toEqual({ tile: "local", kindLabel: "Local model" });
    expect(tileOf({ agent: "pi", provider: "ollama", label: "Pi" })).toEqual({ tile: "local", kindLabel: "Local model" });
    expect(tileOf({ agent: "pi", label: "Pi" })).toEqual({ tile: "pi", kindLabel: "Pi" });
    expect(tileOf({ agent: "opencode", label: "OpenCode" })).toEqual({ tile: "opencode", kindLabel: "OpenCode" });
    expect(tileOf({ agent: "gemini", label: "Gemini CLI on devbox" })).toEqual({ tile: "other", kindLabel: "Gemini CLI" });
  });

  it("carry the agent's own mark where Coding agents gives a drawing, and none of anything else", () => {
    const mark = '<svg xmlns="http://www.w3.org/2000/svg"><path fill="currentColor" d="M0 0h1v1z"/></svg>';
    const [pc] = build(
      told({
        panes: [
          { pane: "chat-pane", workspace: "acme-api" },
          { pane: "p1", workspace: "acme-api" },
          { pane: "p2", workspace: "acme-api" },
        ],
        agents: [
          { ...chat, icon: mark },
          { ...chat, key: "c2", pane: "p1", icon: "<script>no</script>" },
          { ...chat, key: "c3", pane: "p2", icon: `<svg>${"x".repeat(40_000)}</svg>` },
        ],
      }),
    );
    const items = pc!.spaces.find((space) => space.name === "acme-api")!.items;
    expect(items.find((item) => item.key === "c1")?.mark).toBe(mark);
    expect(items.find((item) => item.key === "c2")?.mark).toBeUndefined();
    expect(items.find((item) => item.key === "c3")?.mark).toBeUndefined();
  });

  it("are none while the Coding agents add-on is not there", () => {
    const [pc] = build(told({ agents: null }));
    expect(pc!.spaces.flatMap((space) => space.items).every((item) => item.type === "term")).toBe(true);
  });
});

describe("the hosts", () => {
  it("keep the order they were given in, with what each says at its right", () => {
    const hosts = build(told());
    expect(hosts.map((host) => host.label)).toEqual(["This PC", "devbox-01"]);
    expect(hosts.map((host) => host.meta)).toEqual(["local", "Rex · 12 ms"]);
  });

  it("say how a server stands, and add workspaces only where that can be done", () => {
    expect(metaOf({ ...rex, state: "connecting" })).toBe("connecting…");
    expect(metaOf({ ...rex, state: "failed" })).toBe("offline");
    expect(metaOf({ ...rex, state: "waiting" })).toBe("reconnecting…");
    expect(metaOf({ ...rex, latencyMs: undefined })).toBe("Rex");
    expect(metaOf({ id: "ssh:box", kind: "ssh", label: "box", state: "connected" })).toBe("SSH");
    const hosts = build(
      told({
        hosts: [local, { ...rex, state: "failed" }, { id: "wsl:Ubuntu", kind: "wsl", label: "Ubuntu", state: "connected" }],
      }),
    );
    expect(hosts.map((host) => host.adds)).toEqual([true, false, true]);
    expect(build(told({ hosts: [local, { ...rex, state: "idle" }] }))[1]!.adds).toBe(true);
  });

  it("say whether a server is reached, being reached again, given up on or never asked for", () => {
    expect(stateOf({ ...rex, state: "connected" })).toBe("up");
    expect(stateOf({ ...rex, state: "connecting" })).toBe("connecting");
    expect(stateOf({ ...rex, state: "waiting" })).toBe("waiting");
    expect(stateOf({ ...rex, state: "failed" })).toBe("offline");
    expect(stateOf({ ...rex, state: "idle" })).toBe("idle");
    // Only a server, or a distribution no session is in yet, is ever anything but reached.
    expect(stateOf({ id: "ssh:box", kind: "ssh", label: "box", state: "failed" })).toBe("up");
    expect(stateOf({ id: "wsl:Ubuntu", kind: "wsl", label: "Ubuntu", state: "idle" })).toBe("idle");
    expect(stateOf({ id: "wsl:Ubuntu", kind: "wsl", label: "Ubuntu", state: "connected" })).toBe("up");
    const [pc, server] = build(told({ hosts: [local, { ...rex, state: "failed", reason: "No route to host." }] }));
    expect(pc!.state).toBe("up");
    expect(server).toMatchObject({ state: "offline", reason: "No route to host." });
    expect(build(told())[1]!.reason).toBeUndefined();
  });
});

describe("the workspaces of a distribution of WSL", () => {
  const ubuntu: HostIn = { id: "wsl:Ubuntu", kind: "wsl", label: "Ubuntu", state: "idle" };
  const workspaces = [
    { name: "acme-api", open: true, holds: true, current: true },
    { name: "site", open: true, holds: false, current: false, root: "/home/ana/site", host: "wsl:Ubuntu" },
    { name: "lost", open: false, holds: false, current: false, host: "wsl:Gone" },
  ];

  it("are listed under it, and one of a distribution that is gone under this machine", () => {
    const [pc, wsl] = build(told({ hosts: [local, ubuntu], workspaces }));
    expect(pc!.spaces.map((space) => space.name)).toEqual(["acme-api", "lost"]);
    expect(wsl).toMatchObject({ kind: "wsl", state: "idle", adds: true, meta: "WSL" });
    expect(wsl!.spaces.map((space) => [space.name, space.place])).toEqual([
      ["site", { machine: "wsl:Ubuntu", root: "/home/ana/site" }],
    ]);
  });

  it("have their folders looked at on the distribution", () => {
    expect(placesOf(told({ hosts: [local, ubuntu], workspaces }))).toEqual([
      { machine: "wsl:Ubuntu", root: "/home/ana/site" },
    ]);
  });
});

describe("the workspaces of this machine", () => {
  it("list open ones with their terminals and closed ones with none", () => {
    const [pc] = build(told());
    const names = pc!.spaces.map((space) => `${space.name}:${space.open}:${space.items.length}`);
    expect(names).toEqual(["acme-api:true:1", "notes:false:0", "web:true:2"]);
  });

  it("title a terminal by what it says, or by its program, and give another machine's", () => {
    const web = build(told())[0]!.spaces.find((space) => space.name === "web")!;
    expect(web.items.map((item) => item.title)).toEqual(["cargo test", "bash"]);
    const titled = build(
      told({
        sessions: [
          { session: "9", program: "cmd.exe", exited: false, workspace: "web", title: "C:\\windows\\system32\\cmd.exe" },
          { session: "8", program: "zsh", exited: false, workspace: "web", title: "/usr/bin/zsh" },
        ],
      }),
    )[0]!.spaces.find((space) => space.name === "web")!;
    expect(titled.items.map((item) => item.title)).toEqual(["cmd", "zsh"]);
    expect(web.items[1]!.sub).toBe("Ubuntu");
    expect(web.items[0]!.sub).toBeUndefined();
  });

  it("call the one with the focused pane's tab the one in use, or else the current one", () => {
    const current = (given: Told) =>
      build(given)[0]!.spaces.filter((space) => space.current).map((space) => space.name);
    expect(current(told())).toEqual(["web"]);
    expect(current(told({ focus: { pane: "p1", workspace: "acme-api" } }))).toEqual(["acme-api"]);
  });
});

describe("a Rex server's sessions", () => {
  it("are its workspaces, the one on show in use", () => {
    const server = build(told())[1]!;
    expect(server.spaces.map((space) => [space.name, space.letter, space.current])).toEqual([
      ["infra", "I", false],
      ["ml-train", "M", true],
    ]);
    expect(server.spaces[0]!.rex).toEqual({ host: "rex:devbox:7300", session: "s1" });
    expect(server.spaces[0]!.key).not.toBe(build(told())[0]!.spaces[0]!.key);
  });
});

describe("tints, letters and names", () => {
  it("draw a name in the same tint each time", () => {
    for (const name of ["acme-api", "web", "infra", "ml-train", "日本"]) {
      expect(tintOf(name)).toBe(tintOf(name));
      expect(tintOf(name)).toBeGreaterThanOrEqual(0);
      expect(tintOf(name)).toBeLessThan(TINTS);
    }
    const used = new Set(["a", "b", "c", "d", "e", "f", "g", "h"].map(tintOf));
    expect(used.size).toBeGreaterThan(1);
  });

  it("name a program by its file", () => {
    expect(programName("C:\\windows\\system32\\cmd.exe")).toBe("cmd");
    expect(programName("/usr/bin/zsh")).toBe("zsh");
    expect(programName("pwsh.EXE")).toBe("pwsh");
    expect(programName("bash")).toBe("bash");
  });

  it("take a letter from the first character", () => {
    expect(letterOf("acme")).toBe("A");
    expect(letterOf("  web")).toBe("W");
    expect(letterOf("")).toBe("?");
    expect(letterOf("😀x")).toBe("😀");
  });

  it("name a new workspace with the first free number", () => {
    expect(freeName([])).toBe("workspace-1");
    expect(freeName(["workspace-1", "workspace-2", "workspace-4"])).toBe("workspace-3");
  });
});

describe("the settings", () => {
  it("fall back to their defaults for anything unusable", () => {
    expect(settingsOf(null)).toEqual({
      position: "left",
      layout: "tabs",
      detail: "balanced",
      density: "comfortable",
      overrides: {},
      terminals: false,
    });
    expect(
      settingsOf({ layout: "split", detail: "nope", density: "compact", terminals: true, overrides: { git: false, x: true, time: "yes" } }),
    ).toEqual({ position: "left", layout: "split", detail: "balanced", density: "compact", overrides: { git: false }, terminals: true });
  });
});
