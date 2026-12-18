// Enough of `lume` for the plugin's code to run in a test: the calls it makes of the
// application are answered here, git's by a function the test gives, and what the views
// would call is called as they would call it.

/** A failure as the application gives it: an error with a code, and what it says of itself. */
export class LumeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly data: unknown = null,
  ) {
    super(message);
    this.name = "LumeError";
  }
}

/** What git wrote, as a test has it answer. */
export interface Answer {
  readonly stdout?: string;
  readonly stderr?: string;
  readonly code?: number;
}

/** One run of git: its arguments after the fixed ones, its folder and its machine. */
export interface Run {
  /** The program, where it is not git. */
  readonly program?: string;
  readonly args: readonly string[];
  readonly cwd?: string;
  readonly machine?: string;
}

/** Answers a run of git, or throws as the application would. */
export type Git = (run: Run) => Answer | Promise<Answer>;

/** A session as `sessions.list()` gives it. */
export interface Session {
  readonly session: string;
  readonly pane?: string;
  readonly program?: string;
  readonly exited?: boolean;
  readonly cwd?: string;
  readonly place?: { machine: string; label: string; kind: string; folder?: string };
}

export interface FakeLume {
  /** Every run of git, in order. */
  readonly runs: Run[];
  readonly kv: Map<string, unknown>;
  /** The sessions there are; changed by the test as it goes. */
  sessions: Session[];
  /** How git answers; changed by the test as it goes. */
  git: Git;
  /** The machines the user was asked about, and those they were asked to sign in to. */
  readonly asked: { machine: string; reason?: string }[];
  readonly signIns: string[];
  /** What the user answers when asked about a machine, or to sign in. */
  allow: boolean;
  signIn: boolean;
  /** How long each timer the code set was to wait. */
  readonly timers: number[];
  /** Calls one of the code's handlers as a view would; a slow one is waited for. */
  call<T = unknown>(name: string, args?: unknown): Promise<T>;
  /** Tells the code a session reported something. */
  report(kind: string, session: string, details: unknown): void;
  /** Runs one of the code's commands. */
  command(name: string, args?: unknown): Promise<unknown>;
  /** What the agents plugin's `sessions` gives; null while it is not there to ask. */
  agentSessions: unknown[] | null;
  /** Answers the agents plugin's other services, where a test gives it. */
  agentCall: ((name: string, args: unknown) => unknown) | null;
  /** The notices the code showed. */
  readonly toasts: string[];
  /** The views opened, and the commands run, by the code. */
  readonly opened: string[];
  readonly executed: { id: string; args: unknown }[];
  /** Calls one of the services the code offers, as another plugin would. */
  serve<T = unknown>(name: string, args?: unknown): Promise<T>;
  /** The events the code sent other plugins, in order. */
  readonly notified: { event: string; data: unknown }[];
  /** What the code set its status items to, in order. */
  readonly statuses: { id: string; text?: string; tooltip?: string }[];
  /** Sends an event of the agents plugin's services, to the code where it listens for it. */
  agentEvent(event: string, data?: unknown): void;
  /** Opens a view, as the window would, and closes it again. */
  openView(): void;
  closeView(): void;
}

const FIXED = 6;

/** Lets what was started, as a call that is not awaited, run on. */
export function settle(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function installLume(git: Git, sessions: Session[] = []): FakeLume {
  const handlers = new Map<string, (args: unknown, from: unknown) => unknown>();
  const commands = new Map<string, (args: unknown) => unknown>();
  const listeners: ((report: unknown) => void)[] = [];
  const opened: (() => void)[] = [];
  const closed: (() => void)[] = [];
  const posts: { event: string; data: unknown }[] = [];
  const runs: Run[] = [];
  const kv = new Map<string, unknown>();
  const timers: number[] = [];
  const services = new Map<string, (args: unknown) => unknown>();
  const notified: { event: string; data: unknown }[] = [];
  const statuses: { id: string; text?: string; tooltip?: string }[] = [];
  const agentListeners: { event: string; listener: (data: unknown) => void }[] = [];
  let ticket = 1;

  const fake: FakeLume = {
    runs,
    kv,
    sessions,
    git,
    asked: [],
    signIns: [],
    allow: true,
    signIn: true,
    timers,
    notified,
    statuses,
    agentEvent(event: string, data: unknown = null) {
      for (const one of [...agentListeners]) if (one.event === event) one.listener(data);
    },
    agentSessions: null,
    agentCall: null,
    toasts: [],
    opened: [],
    executed: [],
    async serve<T>(name: string, args: unknown = null): Promise<T> {
      const handler = services.get(name);
      if (!handler) throw new Error(`no service ${name}`);
      return (await handler(args)) as T;
    },
    async call<T>(name: string, args: unknown = null): Promise<T> {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`no handler for ${name}`);
      const from = { view: "changes", instance: "i1" };
      const mine = `t${ticket++}`;
      const given = typeof args === "object" && args !== null ? { ...args, ticket: mine } : args;
      const answer = (await handler(given, from)) as { started?: boolean } | null;
      if (answer?.started !== true) return answer as T;
      // A slow call says how it went with an event.
      for (;;) {
        const found = posts.find(
          (one) => one.event === "outcome" && (one.data as { ticket: string }).ticket === mine,
        );
        if (found) {
          const outcome = found.data as {
            ok: boolean;
            answer?: unknown;
            code?: string;
            message?: string;
            data?: unknown;
          };
          if (outcome.ok) return outcome.answer as T;
          throw new LumeError(outcome.code ?? "failed", outcome.message ?? "", outcome.data);
        }
        await settle(1);
      }
    },
    report(kind, session, details) {
      for (const listener of listeners) listener({ kind, session, details });
    },
    async command(name, args = null) {
      const run = commands.get(name);
      if (!run) throw new Error(`no command ${name}`);
      return run(args);
    },
    openView() {
      for (const open of opened) open();
    },
    closeView() {
      for (const close of closed) close();
    },
  };

  const lume = {
    LumeError,
    self: { id: "addons.git-review", manifestId: "addons.git-review", name: "Git review", version: "0.0.0-test" },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    timers: {
      setTimeout: (run: () => void, ms = 0) => {
        timers.push(ms);
        return setTimeout(run, Math.min(ms, 50)) as unknown as number;
      },
      clearTimeout: (id: number) => clearTimeout(id),
      setInterval: () => 0,
      clearInterval: () => {},
    },
    settings: { get: async () => ({}), onChange: () => {} },
    status: {
      set: async (id: string, item: { text?: string; tooltip?: string }) => {
        statuses.push({ id, ...item });
      },
      clear: async () => {},
    },
    kv: {
      get: async (key: string) => (kv.has(key) ? structuredClone(kv.get(key)) : null),
      set: async (key: string, value: unknown) => {
        kv.set(key, structuredClone(value));
      },
      delete: async (key: string) => {
        kv.delete(key);
      },
    },
    workspace: { root: async () => null, onChange: () => {} },
    sessions: {
      list: async () => fake.sessions.map((one) => ({ exited: false, program: "sh", ...one })),
      onEvent: (listener: (report: unknown) => void) => {
        listeners.push(listener);
      },
    },
    services: {
      call: async (plugin: string, name: string, args: unknown = null) => {
        if (plugin === "addons.coding-agents" && name === "sessions" && fake.agentSessions !== null) {
          return structuredClone(fake.agentSessions);
        }
        if (plugin === "addons.coding-agents" && name !== "sessions" && fake.agentCall !== null) {
          return structuredClone(await fake.agentCall(name, args));
        }
        throw new LumeError("not_found", "no such plugin");
      },
      onEvent: (plugin: string, event: string, listener: (data: unknown) => void) => {
        const one = { event, listener };
        if (plugin === "addons.coding-agents") agentListeners.push(one);
        return { dispose: () => void agentListeners.splice(agentListeners.indexOf(one), 1) };
      },
      export: (name: string, handler: (args: unknown) => unknown) => {
        services.set(name, handler);
      },
      notify: async (event: string, data: unknown = null) => {
        notified.push({ event, data });
      },
    },
    views: {
      handle: (name: string, handler: (args: unknown, from: unknown) => unknown) => {
        handlers.set(name, handler);
      },
      post: async (_view: string, event: string, data: unknown) => {
        posts.push({ event, data });
      },
      onOpen: (listener: () => void) => {
        opened.push(listener);
      },
      onClose: (listener: () => void) => {
        closed.push(listener);
      },
    },
    commands: {
      register: (name: string, run: (args: unknown) => unknown) => {
        commands.set(name, run);
      },
      execute: async (id: string, args: unknown = null) => {
        fake.executed.push({ id, args });
        return null;
      },
    },
    machines: {
      list: async () => [],
      allow: async (machine: string, reason?: string) => {
        fake.asked.push({ machine, ...(reason === undefined ? {} : { reason }) });
        return fake.allow;
      },
      signIn: async (machine: string) => {
        fake.signIns.push(machine);
        return fake.signIn;
      },
    },
    process: {
      run: async (
        program: string,
        args: string[] = [],
        options: { cwd?: string; machine?: string } = {},
      ) => {
        const run: Run = {
          ...(program === "git" ? {} : { program }),
          args: program === "git" ? args.slice(FIXED) : args,
          ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
          ...(options.machine === undefined ? {} : { machine: options.machine }),
        };
        runs.push(run);
        const answer = await fake.git(run);
        return {
          stdout: answer.stdout ?? "",
          stderr: answer.stderr ?? "",
          code: answer.code ?? 0,
          timedOut: false,
          truncated: false,
        };
      },
    },
    ui: {
      toast: async (message: string) => {
        fake.toasts.push(message);
      },
      confirm: async () => true,
      openView: async (view: string) => {
        fake.opened.push(view);
        return { pane: "p1" };
      },
    },
    clipboard: { write: async () => {} },
  };
  (globalThis as { lume?: unknown }).lume = lume;
  return fake;
}

/** A repository with nothing changed, on the branch `main`, whose top folder is `root`. */
export function cleanRepository(root: string): Git {
  return (run) => {
    const [verb, ...rest] = run.args;
    if (verb === "rev-parse" && rest[0] === "--show-toplevel") return { stdout: `${root}\n` };
    if (verb === "status") return { stdout: "# branch.oid 0123456789abcdef\0# branch.head main\0" };
    return {};
  };
}
