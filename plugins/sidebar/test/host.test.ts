import { beforeAll, describe, expect, it } from "vitest";

import { CALLS, EVENTS, type Snapshot } from "../src/shared.ts";
import { type FakeLume, installLume, settle } from "./support/lume.ts";

let fake: FakeLume;

beforeAll(async () => {
  fake = installLume();
  fake.workspaces = [
    { name: "acme", open: true, holds: true, current: true },
    { name: "web", open: false, holds: false, current: false },
  ];
  fake.sessions = [{ session: "1", program: "zsh", exited: false, pane: "p1", workspace: "acme" }];
  fake.focus = { pane: "p1", workspace: "acme", session: "1" };
  fake.kv.set("pinned", ["1", 7]);
  fake.kv.set("colours", { "local:acme": "green", "local:gone": "no-such-colour" });
  await import("../src/host.ts");
  await settle(5);
});

function snapshots(): Snapshot[] {
  return fake.posts.filter((post) => post.event === EVENTS.snapshot).map((post) => post.payload as Snapshot);
}

describe("the sidebar's code", () => {
  it("sends nothing while no view is open, and everything once one opens", async () => {
    expect(snapshots()).toEqual([]);
    fake.openView();
    await settle(30);
    const [first] = snapshots();
    expect(first?.hosts[0]?.spaces.map((space) => space.name)).toEqual(["acme", "web"]);
    expect(first?.focus).toEqual({ pane: "p1", workspace: "acme", session: "1" });
    expect(first?.pinned).toEqual(["1"]);
  });

  it("sends changes that come together once, as the newest revision", async () => {
    const before = snapshots().length;
    const revision = snapshots().at(-1)!.revision;
    fake.tell("hosts", [
      { id: "local", kind: "local", label: "This PC", state: "connected" },
      { id: "rex:box", kind: "rex", label: "box", state: "connected", latencyMs: 9, sessions: [] },
    ]);
    fake.tell("settings", { density: "compact" });
    fake.tell("focus", null);
    await settle(30);
    const sent = snapshots().slice(before);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.revision).toBeGreaterThan(revision);
    expect(sent[0]!.hosts.map((host) => host.meta)).toEqual(["local", "Rex · 9 ms"]);
    expect(sent[0]!.settings.density).toBe("compact");
    expect(sent[0]!.focus).toBeNull();
  });

  it("reads the sessions again when a workspace opens", async () => {
    fake.sessions = [
      ...fake.sessions,
      { session: "2", program: "pwsh", exited: false, pane: "p2", workspace: "web" },
    ];
    fake.tell("workspaces", [
      { name: "acme", open: true, holds: true, current: false },
      { name: "web", open: true, holds: false, current: true },
    ]);
    await settle(30);
    const web = snapshots().at(-1)!.hosts[0]!.spaces.find((space) => space.name === "web")!;
    expect(web.open).toBe(true);
    expect(web.items.map((item) => item.key)).toEqual(["2"]);
  });

  it("focuses a pane, opens a workspace and a folder", async () => {
    await fake.call(CALLS.activate, { pane: "p2" });
    expect(fake.applied.at(-1)).toEqual({ type: "focus", target: { type: "pane", pane: "p2" } });
    await fake.call(CALLS.openWorkspace, { name: "web" });
    await fake.call(CALLS.openFolder);
    expect(fake.commands.slice(-2)).toEqual([
      { id: "lume.workspace.switch", args: { name: "web" } },
      { id: "lume.workspace.open-folder", args: null },
    ]);
    await expect(fake.call(CALLS.activate, {})).rejects.toThrow("pane");
  });

  it("begins an empty workspace with a name none has, or a new session on a server", async () => {
    fake.workspaces = [...fake.workspaces, { name: "workspace-1", open: false, holds: false, current: false }];
    await fake.call(CALLS.emptyWorkspace, { host: "local" });
    expect(fake.commands.at(-1)).toEqual({ id: "lume.workspace.new", args: { name: "workspace-2" } });
    await fake.call(CALLS.emptyWorkspace, { host: "rex:box" });
    expect(fake.shown.at(-1)).toEqual({ host: "rex:box" });
  });

  it("begins a workspace of a distribution of WSL, and opens the folder dialog there", async () => {
    fake.tell("hosts", [
      { id: "local", kind: "local", label: "This PC", state: "connected" },
      { id: "wsl:Ubuntu", kind: "wsl", label: "Ubuntu", state: "idle" },
    ]);
    await settle(30);
    await fake.call(CALLS.emptyWorkspace, { host: "wsl:Ubuntu" });
    expect(fake.commands.at(-1)).toMatchObject({ id: "lume.workspace.new", args: { host: "wsl:Ubuntu" } });
    await fake.call(CALLS.openFolder, { host: "wsl:Ubuntu" });
    expect(fake.commands.at(-1)).toEqual({ id: "lume.workspace.open-folder", args: { host: "wsl:Ubuntu" } });
    // A host that is not a distribution has the dialog open on this machine.
    await fake.call(CALLS.openFolder, { host: "ssh:box" });
    expect(fake.commands.at(-1)).toEqual({ id: "lume.workspace.open-folder", args: null });
  });

  it("opens a terminal in a workspace, putting that one on show first", async () => {
    const before = fake.commands.length;
    await fake.call(CALLS.newTerminal, { name: "acme" });
    expect(fake.commands.slice(before)).toEqual([
      { id: "lume.workspace.switch", args: { name: "acme" } },
      { id: "lume.tab.new", args: null },
    ]);
    const now = fake.commands.length;
    await fake.call(CALLS.newTerminal, { name: "web" });
    expect(fake.commands.slice(now)).toEqual([{ id: "lume.tab.new", args: null }]);
  });

  it("shows a server's session, and says in the view when that is refused", async () => {
    await fake.call(CALLS.showRex, { host: "rex:box", session: "s1" });
    await settle(5);
    expect(fake.shown.at(-1)).toEqual({ host: "rex:box", session: "s1" });
    await fake.call(CALLS.showRex, { host: "rex:refused" });
    await settle(5);
    expect(fake.posts.at(-1)).toEqual({ to: "i1", event: EVENTS.problem, payload: "the user said no" });
  });

  it("asks for a server to be connected to again", async () => {
    await fake.call(CALLS.connectHost, { host: "rex:box" });
    expect(fake.connected).toEqual(["rex:box"]);
    await expect(fake.call(CALLS.connectHost, {})).rejects.toMatchObject({ code: "invalid" });
  });

  it("pins and unpins, keeping them", async () => {
    await fake.call(CALLS.pin, { key: "2", on: true });
    expect(fake.kv.get("pinned")).toEqual(["1", "2"]);
    await fake.call(CALLS.pin, { key: "1", on: false });
    expect(fake.kv.get("pinned")).toEqual(["2"]);
    await settle(30);
    expect(snapshots().at(-1)!.pinned).toEqual(["2"]);
  });

  it("gives a workspace a colour, takes it away, and keeps it when the workspace is renamed", async () => {
    await settle(30);
    expect(snapshots().at(-1)!.colours).toEqual({ "local:acme": "green" });
    await fake.call(CALLS.spaceColour, { key: "local:web", colour: "#77aaff" });
    expect(fake.kv.get("colours")).toEqual({ "local:acme": "green", "local:web": "#77aaff" });
    await fake.call(CALLS.spaceColour, { key: "local:web", colour: "red" });
    expect(fake.kv.get("colours")).toEqual({ "local:acme": "green", "local:web": "red" });
    await fake.call(CALLS.spaceColour, { key: "local:acme", colour: null });
    await fake.call(CALLS.spaceColour, { key: "local:x", colour: "plaid" });
    expect(fake.kv.get("colours")).toEqual({ "local:web": "red" });
    await fake.call(CALLS.renameWorkspace, { name: "web", to: "site" });
    expect(fake.kv.get("colours")).toEqual({ "local:site": "red" });
    await settle(30);
    expect(snapshots().at(-1)!.colours).toEqual({ "local:site": "red" });
  });

  it("folds the side its panel is at", async () => {
    await fake.runCommand("toggle");
    expect(fake.commands.at(-1)).toEqual({ id: "lume.panel.toggle", args: { panel: "addons.sidebar.sidebar" } });
  });

  it("opens a terminal for a new session while Coding agents is not there", async () => {
    expect(snapshots().at(-1)!.agents).toBe("missing");
    const before = fake.commands.length;
    await fake.call(CALLS.newSession, { name: "web" });
    expect(fake.commands.slice(before)).toEqual([{ id: "lume.tab.new", args: null }]);
  });

  it("opens a terminal at a press on a workspace's \"+\" while Coding agents is not there", async () => {
    const before = fake.commands.length;
    const called = fake.called.length;
    expect(await fake.call(CALLS.add, { name: "web" })).toEqual({ choices: [] });
    expect(fake.commands.slice(before)).toEqual([{ id: "lume.tab.new", args: null }]);
    expect(fake.called.slice(called)).toEqual([]);
  });

  it("lists the agents once Coding agents answers, and reads them again when it says they changed", async () => {
    fake.panes = [{ pane: "chat", workspace: "acme" }];
    fake.agents = [{ key: "c1", pane: "chat", kind: "chat", agent: "claude", label: "Claude Code", title: "Fix it", state: "work", since: 5, subs: [] }];
    fake.tell("session", { kind: "exit", session: "9" });
    await settle(30);
    const acme = () => snapshots().at(-1)!.hosts[0]!.spaces.find((space) => space.name === "acme")!;
    expect(snapshots().at(-1)!.agents).toBe("on");
    expect(acme().items.map((item) => `${item.key}:${item.state}`)).toContain("c1:work");
    fake.agents = [{ ...(fake.agents[0] as object), state: "wait" }];
    fake.tell("agents", { revision: 2 });
    await settle(30);
    expect(acme().items.map((item) => `${item.key}:${item.state}`)).toContain("c1:wait");
  });

  it("has Coding agents name a session, and shows the name it then gives", async () => {
    await fake.call(CALLS.renameSession, { key: "c1", title: "Tax drift" });
    expect(fake.called.at(-1)).toEqual({ plugin: "addons.coding-agents", name: "rename", args: { key: "c1", title: "Tax drift" } });
    await fake.call(CALLS.renameSession, { key: "c1", title: null });
    expect(fake.called.at(-1)).toEqual({ plugin: "addons.coding-agents", name: "rename", args: { key: "c1", title: null } });
    fake.agents = [{ ...(fake.agents[0] as object), title: "Tax drift", named: true }];
    fake.tell("agents", { revision: 3 });
    await settle(30);
    const item = snapshots().at(-1)!.hosts[0]!.spaces.find((space) => space.name === "acme")!.items.find((one) => one.key === "c1");
    expect(item).toMatchObject({ title: "Tax drift", named: true });
  });

  it("starts a new session in a workspace, putting that one on show first", async () => {
    fake.workspaces = fake.workspaces.map((one) => ({ ...one, current: one.name === "web" }));
    fake.tell("workspaces", fake.workspaces);
    await settle(30);
    const before = fake.commands.length;
    await fake.call(CALLS.newSession, { name: "acme" });
    expect(fake.commands.slice(before)).toEqual([{ id: "lume.workspace.switch", args: { name: "acme" } }]);
    expect(fake.called.at(-1)).toEqual({ plugin: "addons.coding-agents", name: "start", args: { job: "sessions" } });
  });

  it("still opens a terminal at a press on the \"+\" where no agent could open", async () => {
    fake.starts = [];
    const before = fake.commands.length;
    expect(await fake.call(CALLS.add, { name: "acme" })).toEqual({ choices: [] });
    expect(fake.called.at(-1)).toEqual({ plugin: "addons.coding-agents", name: "starts", args: { workspace: "acme" } });
    expect(fake.commands.slice(before).at(-1)).toEqual({ id: "lume.tab.new", args: null });
  });

  it("offers the agents that could open beside the terminal, and opens nothing itself", async () => {
    const mark = '<svg xmlns="http://www.w3.org/2000/svg" fill="currentColor"><path d="M0 0h1v1z"/></svg>';
    fake.starts = [
      { agent: "claude", profile: "opus", label: "Claude Code", form: "chat", icon: mark },
      { agent: "claude", profile: "opus", label: "Claude Code", form: "terminal", icon: "<script>no</script>" },
      { agent: "codex", label: "Codex", form: "sideways" },
      "nonsense",
    ];
    const before = fake.commands.length;
    // A mark that is no drawing is left out; the choice stays, with the sidebar's own.
    expect(await fake.call(CALLS.add, { name: "acme" })).toEqual({
      choices: [
        { agent: "claude", profile: "opus", label: "Claude Code", form: "chat", tile: "claude", icon: mark },
        { agent: "claude", profile: "opus", label: "Claude Code", form: "terminal", tile: "claude" },
      ],
    });
    expect(fake.commands.slice(before).filter((one) => one.id === "lume.tab.new")).toEqual([]);
  });

  it("starts the agent that was picked, in the form it was picked in", async () => {
    await fake.call(CALLS.newSession, { name: "acme", agent: "claude", form: "terminal" });
    expect(fake.called.at(-1)).toEqual({
      plugin: "addons.coding-agents",
      name: "start",
      args: { job: "sessions", agent: "claude", form: "terminal" },
    });
    await fake.call(CALLS.newSession, { name: "acme", agent: "claude", profile: "opus", form: "chat" });
    expect(fake.called.at(-1)?.args).toEqual({ job: "sessions", profile: "opus", form: "chat" });
    await expect(fake.call(CALLS.newSession, { name: "acme", agent: "claude", form: "sideways" })).rejects.toMatchObject({
      code: "invalid",
    });
  });

  it("stops sending once the view closes", async () => {
    fake.closeView();
    const before = fake.posts.length;
    fake.tell("hosts", fake.hosts);
    await settle(30);
    expect(fake.posts.length).toBe(before);
  });
});
