/**
 * The conversations that are open. Each has an agent's program running behind it,
 * spoken to over its input and output, and the views that show it; what the agent says
 * is turned into blocks and sent on to those views a few times a second.
 *
 * A conversation's blocks are kept in the plugin's data folder, so that it is there
 * again after a restart even with an agent that cannot give it again itself.
 */

import {
  type Attachment,
  type Block,
  type ChatEvent,
  type ChatSnapshot,
  type ChatState,
  type Choices,
  type Config,
  ERRORS,
  EVENTS,
  type Found,
  type Meta,
  type Op,
  type Phase,
  type Prefs,
  type Profile,
  type AgentDef,
  type SendArgs,
} from "../shared.ts";
import { AcpClient, AUTH_REQUIRED, type ContentBlock, type PermissionOutcome } from "./acp.ts";
import { agentsOf, canResume, enabled } from "./agents.ts";
import { fromBase64, Lines, Utf8Decoder } from "./bytes.ts";
import { Conversation, settled } from "./conversation.ts";
import { CLOSED, RpcFailure } from "./rpc.ts";

/** What the conversations need of the rest of the plugin. */
export interface Env {
  config(): Promise<Config>;
  workspace(): Promise<{ key: string; name: string; root?: string }>;
  found(agent: AgentDef): Promise<Found>;
  prefs(): Promise<Prefs>;
  /** A folder to work in when neither the view nor the workspace names one. */
  folder(): Promise<string | undefined>;
}

/** How often changes are sent on to the views. */
const FLUSH_MS = 40;
/** How long a conversation's program is kept after its last view went. */
const LINGER_MS = 20_000;
/** How long after the last change a conversation is written to the data folder. */
const SAVE_MS = 1_500;
/** The most of a conversation that is kept, as JSON. */
const KEPT_MAX = 1_500_000;
/** The most that is written to a program's input at once. */
const WRITE_MAX = 48_000;
/** How much of what a program wrote beside the protocol is kept, to say why it ended. */
const STDERR_KEPT = 1_200;

interface Running {
  readonly process: number;
  readonly stdin: number;
  readonly client: AcpClient;
  /** What is still to be written, in order. */
  writes: Promise<void>;
  stderr: string;
}

interface Chat {
  readonly id: string;
  agent: AgentDef | null;
  profile: Profile | null;
  cwd: string | undefined;
  session: string | undefined;
  fromTerminal: boolean;
  conv: Conversation;
  phase: Phase;
  problem: Meta["problem"];
  images: boolean;
  since: number | undefined;
  running: Running | null;
  /** Counts the times the conversation's program was started, to tell an old one's end. */
  run: number;
  views: Set<string>;
  answers: Map<string, (outcome: PermissionOutcome) => void>;
  /** The meta the views were last sent, to send it only when it changed. */
  sent: string;
  flushTimer: number | null;
  lingerTimer: number | null;
  saveTimer: number | null;
  loaded: boolean;
}

interface Kept {
  agent?: string;
  profile?: string;
  cwd?: string;
  session?: string;
  title?: string;
  blocks: Block[];
}

function fail(code: string, message: string, data?: unknown): never {
  throw new lume.LumeError(code, message, data);
}

function codeOf(error: unknown): string {
  return error instanceof lume.LumeError ? String(error.code) : "";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function fileUri(path: string): string {
  const slashed = path.replace(/\\/g, "/");
  const absolute = slashed.startsWith("/") ? slashed : `/${slashed}`;
  return `file://${absolute.split("/").map((part, index) => (index === 1 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part))).join("/")}`;
}

function join(root: string, path: string): string {
  const sep = root.includes("\\") && !root.includes("/") ? "\\" : "/";
  return `${root.replace(/[\\/]+$/, "")}${sep}${path.replace(/^[\\/]+/, "").replace(/[\\/]/g, sep)}`;
}

export class Chats {
  private readonly chats = new Map<string, Chat>();
  /** Which conversation each open view shows. */
  private readonly shown = new Map<string, string>();
  private serial = 0;

  constructor(private readonly env: Env) {}

  // ---- views -------------------------------------------------------------------

  /** A view starts, or comes back: it is given its conversation whole. */
  async open(state: ChatState | null, instance: string): Promise<ChatSnapshot> {
    const wanted = typeof state?.chat === "string" && /^[a-z0-9]{6,24}$/.test(state.chat) ? state.chat : this.newId();
    let chat = this.chats.get(wanted);
    if (!chat) {
      chat = this.make(wanted);
      this.chats.set(wanted, chat);
      await this.restore(chat, state ?? {});
    } else if (state?.fromTerminal === true && !chat.running) {
      // It was let go of for the agent's terminal, and comes back from there.
      chat.fromTerminal = true;
      if (state.session) chat.session = state.session;
    }
    this.attach(chat, instance);
    if (chat.phase === "choose" && chat.agent) void this.start(chat);
    return this.snapshot(chat);
  }

  /** A view went. Its conversation's program is kept a while, in case it comes back. */
  closed(instance: string): void {
    const id = this.shown.get(instance);
    this.shown.delete(instance);
    const chat = id === undefined ? undefined : this.chats.get(id);
    if (!chat) return;
    chat.views.delete(instance);
    if (chat.views.size > 0) return;
    if (chat.lingerTimer !== null) lume.timers.clearTimeout(chat.lingerTimer);
    chat.lingerTimer = lume.timers.setTimeout(() => {
      chat.lingerTimer = null;
      if (chat.views.size > 0) return;
      void this.save(chat).then(() => {
        this.stop(chat, "its view was closed");
        this.chats.delete(chat.id);
      });
    }, LINGER_MS);
  }

  of(instance: string): Chat {
    const id = this.shown.get(instance);
    const chat = id === undefined ? undefined : this.chats.get(id);
    if (!chat) fail(ERRORS.noSession, "This view has no conversation yet.");
    return chat;
  }

  /** Every conversation's program is stopped and its blocks written, as the plugin stops. */
  shutdown(): void {
    for (const chat of this.chats.values()) {
      void this.save(chat);
      this.stop(chat, "the plugin was stopped");
    }
  }

  // ---- what a view asks for ------------------------------------------------------

  async send(instance: string, args: SendArgs): Promise<void> {
    const chat = this.of(instance);
    const running = chat.running;
    if (chat.phase === "working") fail(ERRORS.busy, "The agent is still working on the last message.");
    if (!running || chat.phase !== "ready" || !chat.session) {
      fail(ERRORS.notRunning, "The agent is not running.");
    }
    const text = typeof args.text === "string" ? args.text : "";
    const atts = Array.isArray(args.atts) ? args.atts.slice(0, 20) : [];
    if (text.trim() === "" && atts.length === 0) return;
    const prompt: ContentBlock[] = [];
    if (text !== "") prompt.push({ type: "text", text });
    for (const att of atts) {
      if (att.kind === "image" && typeof att.data === "string" && typeof att.mime === "string") {
        if (chat.images) prompt.push({ type: "image", data: att.data, mimeType: att.mime });
      } else if (att.kind === "file" && typeof att.path === "string" && chat.cwd) {
        prompt.push({ type: "resource_link", uri: fileUri(join(chat.cwd, att.path)), name: att.path });
      }
    }
    const shownAtts: Attachment[] = atts.map((att) => ({
      kind: att.kind,
      name: att.name,
      ...(att.path ? { path: att.path } : {}),
      ...(att.meta ? { meta: att.meta } : {}),
    }));
    const now = Date.now();
    chat.conv.user(text, shownAtts, now);
    chat.phase = "working";
    chat.since = now;
    this.touch(chat);
    const session = chat.session;
    const run = chat.run;
    running.client.prompt(session, prompt).then(
      (reason) => {
        if (chat.run !== run) return;
        const at = Date.now();
        chat.conv.endTurn(at, reason === "cancelled");
        if (reason === "cancelled") chat.conv.note("Stopped.", "info", at);
        else if (reason === "max_tokens") chat.conv.note("The answer was cut off: it reached the model's limit.", "warn", at);
        else if (reason === "max_turn_requests") chat.conv.note("The agent stopped after as many steps as it takes in one turn.", "warn", at);
        else if (reason === "refusal") chat.conv.note("The agent declined to go on with this.", "warn", at);
        this.settle(chat);
      },
      (error: unknown) => {
        if (chat.run !== run) return;
        const at = Date.now();
        chat.conv.endTurn(at, true);
        if (!(error instanceof RpcFailure && error.code === CLOSED)) {
          chat.conv.note(`The agent could not finish: ${messageOf(error)}`, "error", at);
        }
        this.settle(chat);
      },
    );
  }

  cancel(instance: string): void {
    const chat = this.of(instance);
    if (chat.phase !== "working" || !chat.running || !chat.session) return;
    // The questions the agent is waiting on are answered first, as the protocol asks.
    for (const [id, answer] of chat.answers) {
      answer({ outcome: "cancelled" });
      chat.conv.resolve(id, null);
    }
    chat.answers.clear();
    chat.running.client.cancel(chat.session);
    this.touch(chat);
  }

  permit(instance: string, block: string, option: string): void {
    const chat = this.of(instance);
    const answer = chat.answers.get(block);
    if (!answer) fail(ERRORS.unknown, "That question is no longer open.");
    chat.answers.delete(block);
    answer({ outcome: "selected", optionId: option });
    chat.conv.resolve(block, option);
    this.touch(chat);
  }

  async set(instance: string, what: "mode" | "model" | "effort", value: string): Promise<void> {
    const chat = this.of(instance);
    const running = chat.running;
    if (!running || !chat.session) fail(ERRORS.notRunning, "The agent is not running.");
    const source = chat.conv.sources[what];
    try {
      if (source !== undefined) {
        const options = await running.client.setConfig(chat.session, source, value);
        if (options) chat.conv.config(options);
      } else if (what === "mode") {
        await running.client.setMode(chat.session, value);
      } else if (what === "model") {
        await running.client.setModel(chat.session, value);
      } else {
        fail(ERRORS.unknown, "This agent has no such choice.");
      }
    } catch (error) {
      if (error instanceof lume.LumeError) throw error;
      fail(ERRORS.protocol, `The agent did not take that: ${messageOf(error)}`);
    }
    chat.conv.offer[what] = value;
    chat.conv.offerChanged = true;
    this.touch(chat);
  }

  /** Another agent or profile for the view: the conversation starts over with it. */
  async choose(instance: string, agent: string | undefined, profile: string | undefined): Promise<void> {
    const chat = this.of(instance);
    const config = await this.env.config();
    const picked = config.profiles.find((one) => one.id === profile) ?? null;
    const wanted = picked?.agent ?? agent;
    const def = agentsOf(config).find((one) => one.id === wanted);
    if (!def) fail(ERRORS.unknown, "There is no such agent.");
    this.stop(chat, "another agent was chosen");
    chat.agent = def;
    chat.profile = picked;
    chat.session = undefined;
    chat.fromTerminal = false;
    chat.conv = new Conversation();
    chat.conv.reset();
    chat.phase = "choose";
    chat.problem = undefined;
    this.touch(chat);
    void this.start(chat);
  }

  /** The same agent again, from nothing or going on with what there was. */
  async restart(instance: string, fresh: boolean): Promise<void> {
    const chat = this.of(instance);
    if (!chat.agent) fail(ERRORS.unknown, "No agent was chosen.");
    this.stop(chat, "the conversation was started again");
    if (fresh) {
      chat.session = undefined;
      chat.fromTerminal = false;
      chat.conv = new Conversation();
      chat.conv.reset();
    }
    chat.phase = "choose";
    chat.problem = undefined;
    this.touch(chat);
    void this.start(chat);
  }

  /**
   * Lets go of a conversation's program so that the agent's own terminal can take the
   * conversation over, and says what that needs.
   */
  async release(instance: string): Promise<{ chat: string; agent: AgentDef; cwd: string; session?: string }> {
    const chat = this.of(instance);
    if (!chat.agent || !chat.cwd) fail(ERRORS.notRunning, "There is no agent to show in a terminal.");
    if (chat.phase === "working") fail(ERRORS.busy, "The agent is working. Stop it first, or wait.");
    await this.save(chat);
    this.stop(chat, "the conversation moved to a terminal");
    // Nothing runs behind it now: if a view shows it again, the agent is started again.
    chat.phase = "choose";
    return {
      chat: chat.id,
      agent: chat.agent,
      cwd: chat.cwd,
      ...(chat.session && canResume(chat.agent) ? { session: chat.session } : {}),
    };
  }

  /** Tells every chat view that what it may choose from changed. */
  async choicesChanged(): Promise<void> {
    for (const chat of this.chats.values()) {
      chat.sent = "";
      this.touch(chat);
    }
  }

  // ---- inside ------------------------------------------------------------------

  private newId(): string {
    this.serial += 1;
    return `c${Date.now().toString(36)}${this.serial.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  }

  private make(id: string): Chat {
    return {
      id,
      agent: null,
      profile: null,
      cwd: undefined,
      session: undefined,
      fromTerminal: false,
      conv: new Conversation(),
      phase: "choose",
      problem: undefined,
      images: false,
      since: undefined,
      running: null,
      run: 0,
      views: new Set(),
      answers: new Map(),
      sent: "",
      flushTimer: null,
      lingerTimer: null,
      saveTimer: null,
      loaded: false,
    };
  }

  private attach(chat: Chat, instance: string): void {
    const before = this.shown.get(instance);
    if (before !== undefined && before !== chat.id) this.closed(instance);
    this.shown.set(instance, chat.id);
    chat.views.add(instance);
    if (chat.lingerTimer !== null) {
      lume.timers.clearTimeout(chat.lingerTimer);
      chat.lingerTimer = null;
    }
  }

  /** What was kept of a conversation, and what the view says of it, made one. */
  private async restore(chat: Chat, state: ChatState): Promise<void> {
    let kept: Kept | null = null;
    try {
      kept = JSON.parse(await lume.fs.read(this.file(chat.id))) as Kept;
    } catch {
      kept = null;
    }
    const config = await this.env.config();
    const workspace = await this.env.workspace();
    const agents = agentsOf(config);
    const profile = config.profiles.find((one) => one.id === (state.profile ?? kept?.profile)) ?? null;
    const wanted = state.agent ?? kept?.agent ?? profile?.agent;
    chat.agent = agents.find((agent) => agent.id === wanted) ?? null;
    chat.profile = profile;
    chat.cwd = state.cwd ?? kept?.cwd ?? workspace.root ?? (await this.env.folder());
    chat.session = state.session ?? kept?.session;
    chat.fromTerminal = state.fromTerminal === true;
    if (kept && Array.isArray(kept.blocks)) chat.conv = new Conversation(kept.blocks);
    if (kept?.title) chat.conv.offer.title = kept.title;
    chat.loaded = true;
  }

  private file(id: string): string {
    return `\${plugin-data}/chat-${id}.json`;
  }

  private async save(chat: Chat): Promise<void> {
    if (chat.saveTimer !== null) {
      lume.timers.clearTimeout(chat.saveTimer);
      chat.saveTimer = null;
    }
    if (!chat.loaded || (chat.conv.blocks.length === 0 && !chat.session)) return;
    let blocks = chat.conv.blocks.map(settled);
    let text = "";
    for (;;) {
      const kept: Kept = {
        ...(chat.agent ? { agent: chat.agent.id } : {}),
        ...(chat.profile ? { profile: chat.profile.id } : {}),
        ...(chat.cwd ? { cwd: chat.cwd } : {}),
        ...(chat.session ? { session: chat.session } : {}),
        ...(chat.conv.offer.title ? { title: chat.conv.offer.title } : {}),
        blocks,
      };
      text = JSON.stringify(kept);
      if (text.length <= KEPT_MAX || blocks.length <= 4) break;
      // Too much to keep: the oldest part goes.
      blocks = blocks.slice(Math.ceil(blocks.length / 4));
    }
    try {
      await lume.fs.write(this.file(chat.id), text);
    } catch (error) {
      lume.log.warn(`a conversation could not be kept: ${messageOf(error)}`);
    }
  }

  private async choices(): Promise<Choices> {
    const config = await this.env.config();
    const workspace = await this.env.workspace();
    const agents = agentsOf(config).filter((agent) => enabled(config, workspace.key, agent.id));
    const found = await Promise.all(agents.map((agent) => this.env.found(agent)));
    return {
      agents: agents.map((agent, index) => ({ id: agent.id, label: agent.label, found: found[index] as Found })),
      profiles: config.profiles.filter((profile) => agents.some((agent) => agent.id === profile.agent)),
    };
  }

  private meta(chat: Chat): Meta {
    const offer = chat.conv.offer;
    return {
      phase: chat.phase,
      ...(chat.agent
        ? { agent: { id: chat.agent.id, label: chat.agent.label, canTerminal: chat.agent.tui.program !== "" } }
        : {}),
      ...(chat.cwd ? { cwd: chat.cwd } : {}),
      ...(chat.session ? { session: chat.session } : {}),
      ...(offer.title ? { title: offer.title } : {}),
      modes: offer.modes,
      ...(offer.mode !== undefined ? { mode: offer.mode } : {}),
      models: offer.models,
      ...(offer.model !== undefined ? { model: offer.model } : {}),
      efforts: offer.efforts,
      ...(offer.effort !== undefined ? { effort: offer.effort } : {}),
      commands: offer.commands,
      ...(offer.usage ? { usage: offer.usage } : {}),
      images: chat.images,
      ...(chat.problem ? { problem: chat.problem } : {}),
      ...(chat.phase === "working" && chat.since !== undefined ? { since: chat.since } : {}),
    };
  }

  private async snapshot(chat: Chat): Promise<ChatSnapshot> {
    // What is on its way to the views is in the snapshot already.
    chat.conv.drain();
    chat.conv.offerChanged = false;
    const meta = this.meta(chat);
    chat.sent = JSON.stringify(meta);
    return {
      chat: chat.id,
      meta,
      blocks: chat.conv.blocks,
      choices: await this.choices(),
      prefs: await this.env.prefs(),
    };
  }

  /** Something changed: the views are told shortly, and the conversation kept later. */
  private touch(chat: Chat): void {
    if (chat.flushTimer === null) {
      chat.flushTimer = lume.timers.setTimeout(() => {
        chat.flushTimer = null;
        this.flush(chat);
      }, FLUSH_MS);
    }
    if (chat.saveTimer !== null) lume.timers.clearTimeout(chat.saveTimer);
    chat.saveTimer = lume.timers.setTimeout(() => {
      chat.saveTimer = null;
      if (chat.phase !== "working") void this.save(chat);
    }, SAVE_MS);
  }

  private flush(chat: Chat): void {
    const ops: Op[] = chat.conv.drain();
    chat.conv.offerChanged = false;
    const meta = this.meta(chat);
    const text = JSON.stringify(meta);
    if (text !== chat.sent) {
      chat.sent = text;
      ops.push({ o: "meta", meta });
    }
    if (ops.length === 0) return;
    const event: ChatEvent = { chat: chat.id, ops };
    for (const instance of chat.views) {
      lume.views.post(instance, EVENTS.chat, event as unknown as never).catch((error: unknown) => {
        // A view that went in the meantime is told nothing.
        if (codeOf(error) !== "not_found") lume.log.warn(`a view was not told of a change: ${messageOf(error)}`);
      });
    }
  }

  private settle(chat: Chat): void {
    chat.phase = chat.running ? "ready" : "stopped";
    chat.since = undefined;
    this.touch(chat);
  }

  private stop(chat: Chat, why: string): void {
    const running = chat.running;
    chat.run += 1;
    chat.running = null;
    for (const answer of chat.answers.values()) answer({ outcome: "cancelled" });
    chat.answers.clear();
    if (chat.phase === "working") chat.conv.endTurn(Date.now(), true);
    chat.since = undefined;
    if (!running) return;
    running.client.close(why);
    lume.process.kill(running.process).catch(() => {
      // It had ended by itself.
    });
  }

  private broken(chat: Chat, code: string, message: string, hint?: string): void {
    chat.phase = "stopped";
    chat.problem = { code, message, ...(hint ? { hint } : {}) };
    this.touch(chat);
  }

  /** Starts the agent's program for a conversation and opens its session. */
  private async start(chat: Chat): Promise<void> {
    const agent = chat.agent;
    if (!agent) return;
    chat.phase = "starting";
    chat.problem = undefined;
    this.touch(chat);
    if (!agent.acp) {
      this.broken(
        chat,
        ERRORS.notInstalled,
        `${agent.label} has no program set that this view can talk to.`,
        "It can still be used in a terminal. Set its protocol command in the settings to use it here.",
      );
      return;
    }
    if (!chat.cwd) {
      this.broken(
        chat,
        ERRORS.noFolder,
        "There is no folder to work in.",
        "Set the workspace's folder, or open a terminal in the project first.",
      );
      return;
    }
    const cwd = chat.cwd;
    chat.run += 1;
    const run = chat.run;

    let spawned: Awaited<ReturnType<typeof lume.process.spawn>> | null = null;
    let denied = false;
    for (const program of [agent.acp.program, ...(agent.acpFallbacks ?? [])]) {
      try {
        spawned = await lume.process.spawn(program, [...agent.acp.args], { cwd });
        break;
      } catch (error) {
        const code = codeOf(error);
        if (code === "denied") denied = true;
        else if (code !== "not_found") {
          this.broken(chat, ERRORS.protocol, `${agent.label} could not be started: ${messageOf(error)}`);
          return;
        }
      }
    }
    if (chat.run !== run) {
      if (spawned) lume.process.kill(spawned.process).catch(() => {});
      return;
    }
    if (!spawned) {
      if (denied) {
        this.broken(
          chat,
          ERRORS.notAllowed,
          `Lume has not been allowed to run \`${agent.acp.program}\` for this plugin.`,
          "Allow it in the plugin's settings view, under the agent.",
        );
      } else {
        this.broken(
          chat,
          ERRORS.notInstalled,
          `\`${agent.acp.program}\` was not found on this machine.`,
          agent.install ? `Install it with: ${agent.install}` : `Install ${agent.label}, or change its command in the settings.`,
        );
      }
      return;
    }

    const { process, stdin, stdout, stderr } = spawned;
    const client = new AcpClient(
      (line) => this.write(chat, running, line),
      {
        update: (session, update) => {
          if (chat.run !== run || (chat.session !== undefined && session !== chat.session)) return;
          chat.conv.apply(update, Date.now());
          this.touch(chat);
        },
        permission: (request) =>
          new Promise<PermissionOutcome>((resolve) => {
            if (chat.run !== run) {
              resolve({ outcome: "cancelled" });
              return;
            }
            const id = chat.conv.permission(request, Date.now());
            chat.answers.set(id, resolve);
            this.touch(chat);
          }),
      },
    );
    const running: Running = { process, stdin, client, writes: Promise.resolve(), stderr: "" };
    chat.running = running;

    const lines = new Lines();
    void this.pump(stdout, (text) => {
      for (const line of lines.push(text)) client.feed(line);
    });
    void this.pump(stderr, (text) => {
      running.stderr = (running.stderr + text).slice(-STDERR_KEPT);
    });
    void lume.process.wait(process).then(
      (exit) => this.ended(chat, run, running, exit.code ?? null),
      () => this.ended(chat, run, running, null),
    );

    try {
      const info = await client.initialize({ name: "lume", title: "Lume", version: lume.self.version });
      chat.images = client.takesImages;
      let setup = null;
      let note: string | null = null;
      const had = chat.conv.blocks.length > 0;
      let session = chat.session;
      if (!session && chat.fromTerminal && client.canList && client.canLoad) {
        session = (await client.listSessions(cwd))[0]?.sessionId;
        if (!session) note = "No earlier conversation of this agent was found in this folder, so this one is new.";
      } else if (!session && chat.fromTerminal) {
        note = `${agent.label} cannot hand a conversation over from its terminal, so this one is new.`;
      }
      if (session && client.canLoad) {
        // The agent gives the conversation again from its start, in place of the copy.
        chat.session = session;
        const copy = chat.conv.blocks.slice();
        chat.conv.reset();
        try {
          setup = await client.loadSession(session, cwd);
        } catch (error) {
          setup = null;
          chat.session = undefined;
          // The agent did not give it again: what Lume kept of it is shown still.
          chat.conv.restore(copy);
          note = `The earlier conversation could not be opened again (${messageOf(error)}), so this one is new.`;
        }
        chat.conv.endTurn(Date.now(), false);
      } else if (session) {
        chat.session = undefined;
        if (had) note = `${agent.label} cannot go on with an earlier conversation. What is shown above is Lume's copy; the agent starts from here.`;
      }
      if (setup === null) {
        setup = await client.newSession(cwd);
        if (typeof setup.sessionId !== "string") throw new Error("the agent opened no session");
        chat.session = setup.sessionId;
      }
      if (chat.run !== run) return;
      chat.fromTerminal = false;
      chat.conv.setup(setup);
      if (info.agentInfo?.title && !chat.conv.offer.title) chat.conv.offerChanged = true;
      if (note) chat.conv.note(note, "info", Date.now());
      chat.phase = "ready";
      this.touch(chat);
      await this.applyProfile(chat);
    } catch (error) {
      if (chat.run !== run) return;
      const auth = error instanceof RpcFailure && error.code === AUTH_REQUIRED && !client.rpc.ended;
      const said = running.stderr.trim();
      this.stop(chat, "it could not be started");
      this.broken(
        chat,
        ERRORS.protocol,
        auth
          ? `${agent.label} wants you to sign in first.`
          : `${agent.label} did not start a conversation: ${messageOf(error)}`,
        auth
          ? `Run \`${agent.tui.program}\` in a terminal once and sign in, then try again.`
          : said !== ""
            ? said
            : undefined,
      );
    }
  }

  /** The mode and model a profile names, where the agent offers them. */
  private async applyProfile(chat: Chat): Promise<void> {
    const profile = chat.profile;
    if (!profile) return;
    const [instance] = chat.views;
    if (instance === undefined) return;
    const offer = chat.conv.offer;
    for (const what of ["mode", "model"] as const) {
      const value = profile[what];
      const list = what === "mode" ? offer.modes : offer.models;
      if (value === undefined || offer[what] === value || !list.some((one) => one.id === value)) continue;
      try {
        await this.set(instance, what, value);
      } catch (error) {
        lume.log.warn(`the profile's ${what} was not taken: ${messageOf(error)}`);
      }
    }
  }

  private ended(chat: Chat, run: number, running: Running, code: number | null): void {
    running.client.close("the agent's program ended");
    if (chat.run !== run || chat.running !== running) return;
    const working = chat.phase === "working";
    this.stop(chat, "the agent's program ended");
    if (working) chat.conv.note("The agent's program ended in the middle of its answer.", "error", Date.now());
    const said = running.stderr.trim();
    this.broken(
      chat,
      ERRORS.protocol,
      `${chat.agent?.label ?? "The agent"}'s program ended${code === null ? "" : ` with code ${code}`}.`,
      said !== "" ? said : undefined,
    );
  }

  /** Reads a program's output to its end, as text. */
  private async pump(stream: number, take: (text: string) => void): Promise<void> {
    const decoder = new Utf8Decoder();
    try {
      for (;;) {
        const piece = await lume.streams.read(stream, { encoding: "base64", max: 32 * 1024 });
        if (piece === null) return;
        take(decoder.decode(fromBase64(piece)));
      }
    } catch {
      // The stream went with its program.
    }
  }

  private write(chat: Chat, running: Running, line: string): void {
    const text = `${line}\n`;
    running.writes = running.writes
      .then(async () => {
        for (let at = 0; at < text.length; at += WRITE_MAX) {
          await lume.streams.write(running.stdin, text.slice(at, at + WRITE_MAX));
        }
      })
      .catch((error: unknown) => {
        if (chat.running === running) running.client.close(`it could not be written to: ${messageOf(error)}`);
      });
  }
}
