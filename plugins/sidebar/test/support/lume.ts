// Enough of `lume` for the plugin's code to run in a test: what it asks of the
// application is answered from what the test sets, what it does is written down, and
// what the view would call is called as the view would call it.

export class LumeError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "LumeError";
  }
}

type Listener = (value: unknown) => void;

export interface FakeLume {
  hosts: unknown[];
  workspaces: { name: string; open: boolean; holds: boolean; current: boolean }[];
  sessions: unknown[];
  focus: unknown;
  settings: unknown;
  /** Every pane with its workspace. */
  panes: { pane: string; workspace: string }[];
  /** What Coding agents says of its sessions; null while it is not there to ask. */
  agents: unknown[] | null;
  /** What Coding agents says a new session can be, wherever it is asked. */
  starts: unknown[];
  /**
   * How Git review answers its `status` and `pull`, given the places asked about; null
   * while it is not there to ask.
   */
  git: {
    status: (places: unknown[]) => unknown[];
    pull: (places: unknown[]) => unknown[];
    /** How the review by session stands; left out for a Git review without it. */
    review?: () => unknown;
  } | null;
  /** Git review's services that were called, with their arguments. */
  readonly gitCalled: { name: string; args: unknown }[];
  /** The services of other plugins that were called, with their arguments. */
  readonly called: { plugin: string; name: string; args: unknown }[];
  /** The views open when the code starts. */
  instances: { instance: string; view: string; place: string }[];
  readonly kv: Map<string, unknown>;
  /** The settings the code wrote, in order. */
  readonly settingsSet: { key: string; value: unknown }[];
  /** The application's commands run, with their arguments. */
  readonly commands: { id: string; args: unknown }[];
  /** The layout intents applied. */
  readonly applied: unknown[];
  /** The servers' sessions put on show. */
  readonly shown: { host: string; session?: string }[];
  /** The servers the code asked to be connected to again. */
  readonly connected: string[];
  /** What was sent to views. */
  readonly posts: { to: string; event: string; payload: unknown }[];
  call<T = unknown>(name: string, args?: unknown): Promise<T>;
  /** Tells the code something changed, as the application would. */
  tell(topic: "workspaces" | "hosts" | "focus" | "settings" | "session" | "agents" | "git", value: unknown): void;
  runCommand(name: string): Promise<unknown>;
  openView(): void;
  closeView(): void;
}

export function settle(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function installLume(): FakeLume {
  const handlers = new Map<string, (args: unknown, from: unknown) => unknown>();
  const own = new Map<string, (args: unknown) => unknown>();
  const listeners = new Map<string, Listener[]>();
  const opened: ((view: unknown) => void)[] = [];
  const closed: ((view: unknown) => void)[] = [];
  const view = { instance: "i1", view: "sidebar", place: "panel" };
  const listen = (topic: string) => (listener: Listener) => {
    listeners.set(topic, [...(listeners.get(topic) ?? []), listener]);
    return { dispose: () => undefined };
  };

  const fake: FakeLume = {
    hosts: [{ id: "local", kind: "local", label: "This PC", state: "connected" }],
    workspaces: [],
    sessions: [],
    focus: null,
    settings: {},
    panes: [],
    agents: null,
    starts: [],
    git: null,
    gitCalled: [],
    called: [],
    instances: [],
    kv: new Map(),
    commands: [],
    settingsSet: [],
    applied: [],
    shown: [],
    connected: [],
    posts: [],
    async call<T>(name: string, args: unknown = null): Promise<T> {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`no handler for ${name}`);
      return (await handler(args, { instance: "i1", view: "sidebar", place: "panel" })) as T;
    },
    tell(topic, value) {
      const named =
        topic === "agents"
          ? "event:addons.coding-agents:sessions"
          : topic === "git"
            ? "event:addons.git-review:status"
            : topic;
      for (const listener of listeners.get(named) ?? []) listener(value);
    },
    async runCommand(name) {
      const run = own.get(name);
      if (!run) throw new Error(`no command ${name}`);
      return run(null);
    },
    openView() {
      for (const open of opened) open(view);
    },
    closeView() {
      for (const close of closed) close(view);
    },
  };

  const lume = {
    LumeError,
    self: { id: "addons.sidebar", manifestId: "addons.sidebar", name: "Sidebar", version: "0.0.0-test" },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    timers: {
      setTimeout: (run: () => void, ms = 0) => setTimeout(run, Math.min(ms, 10)) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
    },
    settings: {
      get: async () => fake.settings,
      onChange: listen("settings"),
      // Written as the configuration would: everyone listening hears all the settings.
      set: async (key: string, value: unknown = null) => {
        fake.settingsSet.push({ key, value });
        const next = { ...(fake.settings as Record<string, unknown>) };
        if (value === null) delete next[key];
        else next[key] = value;
        fake.settings = next;
        for (const listener of listeners.get("settings") ?? []) listener(structuredClone(next));
      },
    },
    kv: {
      get: async (key: string) => structuredClone(fake.kv.get(key) ?? null),
      set: async (key: string, value: unknown) => void fake.kv.set(key, structuredClone(value)),
    },
    workspace: {
      list: async () => structuredClone(fake.workspaces),
      onListChange: listen("workspaces"),
      panes: async () => structuredClone(fake.panes),
    },
    services: {
      call: async (plugin: string, name: string, args: unknown = null) => {
        if (plugin === "addons.git-review") {
          fake.gitCalled.push({ name, args });
          if (fake.git === null) throw new LumeError("not_found", `${plugin} is not installed`);
          const places = ((args as { places?: unknown[] } | null)?.places ?? []) as unknown[];
          if (name === "review.state") {
            if (fake.git.review === undefined) throw new LumeError("not_found", "no such service");
            return structuredClone(fake.git.review());
          }
          if (name === "review.open" || name === "machine.unblock") return null;
          return structuredClone(name === "status" ? fake.git.status(places) : fake.git.pull(places));
        }
        fake.called.push({ plugin, name, args });
        if (fake.agents === null) throw new LumeError("not_found", `${plugin} is not installed`);
        if (name === "starts") return { starts: structuredClone(fake.starts) };
        return name === "sessions" ? structuredClone(fake.agents) : { ticket: "s1", pane: "p9" };
      },
      onEvent: (plugin: string, event: string, listener: Listener) => listen(`event:${plugin}:${event}`)(listener),
    },
    hosts: {
      list: async () => structuredClone(fake.hosts),
      onChange: listen("hosts"),
      show: async (host: string, session?: string) => {
        if (host === "rex:refused") throw new LumeError("denied", "the user said no");
        fake.shown.push(session === undefined ? { host } : { host, session });
      },
      connect: async (host: string) => {
        fake.connected.push(host);
      },
    },
    sessions: { list: async () => structuredClone(fake.sessions), onEvent: listen("session") },
    panes: { focused: async () => structuredClone(fake.focus), onFocus: listen("focus") },
    layout: { apply: async (intent: unknown) => void fake.applied.push(intent) },
    commands: {
      execute: async (id: string, args: unknown = null) => void fake.commands.push({ id, args }),
      register: (name: string, run: (args: unknown) => unknown) => {
        own.set(name, run);
        return { dispose: () => undefined };
      },
    },
    views: {
      handle: (name: string, handler: (args: unknown, from: unknown) => unknown) => {
        handlers.set(name, handler);
        return { dispose: () => undefined };
      },
      post: async (to: string, event: string, payload: unknown) => void fake.posts.push({ to, event, payload }),
      instances: async () => structuredClone(fake.instances),
      onOpen: (listener: (view: unknown) => void) => {
        opened.push(listener);
        return { dispose: () => undefined };
      },
      onClose: (listener: (view: unknown) => void) => {
        closed.push(listener);
        return { dispose: () => undefined };
      },
    },
  };
  (globalThis as unknown as { lume: unknown }).lume = lume;
  return fake;
}
