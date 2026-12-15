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
  type Follow,
  type Found,
  type Meta,
  type Op,
  type OpenHow,
  type Phase,
  type Prefs,
  type Profile,
  type AgentDef,
  type SendArgs,
  type SessionPage,
  type SessionScope,
  type SignInMethod,
  VIEWS,
} from "../shared.ts";
import type { AuthMethod, ContentBlock, PermissionOutcome } from "./acp.ts";
import { agentsOf, canResume, enabled, profileOf } from "./agents.ts";
import { applyProfile, setOne } from "./apply.ts";
import { modeKind } from "./catalogue.ts";
import { Conversation, settled } from "./conversation.ts";
import { type ChatHold, holdersOf, type TerminalHold } from "./holders.ts";
import { chatLaunch, type Skipped, skippedNote } from "./launch.ts";
import { type Link, LinkFailure, openLink } from "./link.ts";
import { openSession } from "./opening.ts";
import { CLOSED, RpcFailure } from "./rpc.ts";
import { byAgent, shownMethods, signInCommand, usable } from "./signin.ts";

/** What the conversations need of the rest of the plugin. */
export interface Env {
  config(): Promise<Config>;
  /** The workspace in use; `machine` is the distribution of WSL its folder is in, where it is one. */
  workspace(): Promise<{ key: string; name: string; root?: string; machine?: string }>;
  /** Whether an agent's programs are on this machine, or on the machine named. */
  found(agent: AgentDef, machine?: string): Promise<Found>;
  prefs(): Promise<Prefs>;
  /** A folder to work in when neither the view nor the workspace names one. */
  folder(): Promise<string | undefined>;
  /** A running agent said what it offers, for the provider it was started with. */
  offered(agent: string, provider: string, offer: Offer): void;
  /** The models that were last picked for an agent, newest first; and one more. */
  recent?: { of(agent: string): readonly string[]; picked(agent: string, model: string): void };
  /** Something about a conversation changed that other plugins may be told. */
  changed?(): void;
  /**
   * Asks the user to let the plugin run the agents' programs in a distribution of WSL,
   * for a conversation they opened there; whether they did.
   */
  allowOn?(machine: string): Promise<boolean>;
  /** The terminals that run an agent on a session now, where the session is known. */
  terminals?(agent: string): Promise<readonly TerminalHold[]>;
  /** A conversation's agent opened its session: what it can do is known now. */
  opened?(chat: string): void;
}

/** What a running agent offers, as it is kept for choosing from when none runs. */
export interface Offer {
  readonly models: readonly { readonly id: string; readonly name: string }[];
  readonly modes: readonly string[];
  readonly efforts: readonly string[];
}

/** How often changes are sent on to the views. */
const FLUSH_MS = 40;
/** How long a conversation's program is kept after its last view went. */
const LINGER_MS = 20_000;
/** How long after the last change a conversation is written to the data folder. */
const SAVE_MS = 1_500;
/** The most of a conversation that is kept, as JSON. */
const KEPT_MAX = 1_500_000;
/** How often a followed session is looked at for changes. */
const FOLLOW_MS = 1_500;
/** The least time between two readings of a followed session: some agents start a program for each. */
const READ_GAP_MS = 2_000;
/** How long after a followed session last changed its agent is taken to be at work. */
const BUSY_MS = 8_000;
/** How long a turn that is stopped for another session is given to end by itself. */
const STOP_WAIT_MS = 3_000;

/** What signing in from a terminal runs, for whoever opens the terminal. */
export interface TerminalSignIn {
  readonly chat: string;
  readonly cwd: string;
  readonly program: string;
  readonly args: string[];
  readonly env: Record<string, string>;
  /** The agent's name and the way's, for the terminal's title. */
  readonly title: string;
  /** The distribution of WSL it runs in, where the conversation's agent runs there. */
  readonly machine?: string;
}

interface Chat {
  readonly id: string;
  agent: AgentDef | null;
  profile: Profile | null;
  cwd: string | undefined;
  /** The distribution of WSL its agent runs in; its folder is a path there. */
  machine: string | undefined;
  session: string | undefined;
  fromTerminal: boolean;
  /** When the agent's program started in the terminal the chat comes from, where that is known. */
  terminalStarted: number | undefined;
  conv: Conversation;
  phase: Phase;
  problem: Meta["problem"];
  images: boolean;
  since: number | undefined;
  /** When its last turn ended, if one did since it was opened. */
  turnEndedAt: number | undefined;
  running: Link | null;
  /** Ends a program that was started and has not answered yet. */
  starting: (() => void) | null;
  /** Counts the times the conversation's program was started, to tell an old one's end. */
  run: number;
  /** The ways to sign in the agent named when it last asked for it, and the program that named them. */
  signIn: { program: string; methods: AuthMethod[]; shown: SignInMethod[] } | null;
  /** The way to sign in the user picked, for the next start. */
  signInWith: string | undefined;
  /** The profile's instructions have yet to be sent, with the session's first message. */
  notesDue: boolean;
  /** What is said in it as soon as its agent is ready, where it was opened to say it. */
  kick: Kick | null;
  views: Set<string>;
  answers: Map<string, (outcome: PermissionOutcome) => void>;
  /** The meta the views were last sent, to send it only when it changed. */
  sent: string;
  flushTimer: number | null;
  lingerTimer: number | null;
  saveTimer: number | null;
  loaded: boolean;
  /** Its running agent can list its sessions. */
  canList: boolean;
  /** It follows a session that a terminal has, and has none of its own. */
  follow: Following | null;
  /**
   * Where what the agent says of the session goes while it is read again: a copy, which
   * the conversation then takes what changed from.
   */
  sink: Conversation | null;
}

/** A session followed as a terminal has it. */
interface Following {
  pane: string | undefined;
  title: string | undefined;
  busy: boolean;
  waiting: boolean;
  ended: boolean;
  problem: string | undefined;
  /** When the session last changed as its agent lists it, when that was last looked at. */
  seen: string | undefined;
  /** When it was last read, and when it was last seen to change. */
  readAt: number;
  changedAt: number;
  timer: number | null;
  reading: boolean;
  /** It changed while it was read, or too soon after: it is read again at the next look. */
  due: boolean;
}

function following(pane: string | undefined, title: string | undefined): Following {
  return {
    pane,
    title,
    busy: false,
    waiting: false,
    ended: false,
    problem: undefined,
    seen: undefined,
    readAt: 0,
    changedAt: 0,
    timer: null,
    reading: false,
    due: false,
  };
}

/** A first message held for a conversation that is being opened for it. */
interface Kick {
  readonly text: string;
  /** Told once: whether it was said, and why not where it was not. */
  readonly done: (sent: boolean, message?: string) => void;
  /** Nobody waits for it any more. */
  gone: boolean;
}

/** A conversation as other plugins are told of it. */
export interface ChatAbout {
  readonly agent?: string;
  readonly label?: string;
  readonly title?: string;
  /** The title is one the user gave it. */
  readonly named?: boolean;
  readonly cwd?: string;
  /** A turn is under way. */
  readonly busy: boolean;
  /** Its agent runs and takes a message. */
  readonly ready: boolean;
}

/** How a conversation stands: what the sessions other plugins are told of are made from. */
export interface ChatStatus {
  readonly phase: Phase;
  /** The questions the agent waits on the user for. */
  readonly questions: number;
  readonly turnEndedAt?: number;
  /** The profile's provider, where it names one. */
  readonly provider?: string;
  readonly blocks: readonly Block[];
}

interface Kept {
  agent?: string;
  profile?: string;
  cwd?: string;
  machine?: string;
  session?: string;
  title?: string;
  /** The title the user gave it. */
  named?: string;
  notesDue?: boolean;
  blocks: Block[];
}

/** A distribution's name, from its machine's id: `wsl:me@Ubuntu` is Ubuntu. */
function machineName(machine: string): string {
  return machine.replace(/^wsl:/, "").replace(/^[^@]*@/, "");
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
  /** First messages for conversations that have yet to be opened, by the name each goes by. */
  private readonly kicks = new Map<string, Kick>();
  private serial = 0;

  constructor(private readonly env: Env) {}

  // ---- views -------------------------------------------------------------------

  /** A view starts, or comes back: it is given its conversation whole. */
  async open(state: ChatState | null, instance: string): Promise<ChatSnapshot> {
    const wanted = typeof state?.chat === "string" && /^[a-z0-9]{6,24}$/.test(state.chat) ? state.chat : this.newId();
    let chat = this.chats.get(wanted);
    if (!chat) {
      // A session that another chat has open is shown from that chat: its agent's program
      // is the one that has it, and a second one would not see what the first does.
      const shared = state?.fromTerminal === true ? undefined : this.liveWith(state?.agent, state?.session);
      if (shared) {
        this.attach(shared, instance);
        return this.snapshot(shared);
      }
      chat = this.make(wanted);
      this.chats.set(wanted, chat);
      await this.restore(chat, state ?? {});
      // A view keeps the name of its first message; the message itself is said once.
      const kick = typeof state?.kick === "string" ? this.kicks.get(state.kick) : undefined;
      if (kick && typeof state?.kick === "string") {
        this.kicks.delete(state.kick);
        chat.kick = kick;
      }
      // One that a terminal has is followed as it goes on there, and not opened again.
      // A chat that a terminal turns into takes the terminal's place, which ends.
      if (state?.fromTerminal !== true && chat.agent && chat.session) {
        const hold = await this.terminalWith(chat.agent.id, chat.session);
        if (hold) {
          chat.follow = following(hold.pane, hold.title);
          chat.kick = null;
        }
      }
    } else if (state?.fromTerminal === true && chat.follow) {
      // The terminal it followed turns back into it: it goes on with the session itself,
      // in the program it has, and its other views with it.
      void this.goOn(chat, state.session);
    } else if (state?.fromTerminal === true && !chat.running) {
      // It was let go of for the agent's terminal, and comes back from there.
      chat.fromTerminal = true;
      chat.terminalStarted = state.terminalStarted;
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
        this.env.changed?.();
      });
    }, LINGER_MS);
  }

  /**
   * Gives a conversation the user's title, by its id, or takes it away for the agent's.
   * Where the agent keeps titles, it is given the title too, and lists the session by it;
   * the answer says whether it was. A title taken away stays with the agent.
   */
  async rename(id: string, title: string | null): Promise<boolean> {
    const chat = this.chats.get(id);
    if (!chat) fail(ERRORS.noSession, "There is no such conversation.");
    chat.conv.name(title);
    this.touch(chat);
    const client = chat.running?.client;
    if (title === null || !chat.session || chat.follow !== null || !client?.canTitle) return false;
    try {
      await client.setTitle(chat.session, title);
      return true;
    } catch {
      return false;
    }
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

  // ---- what other plugins ask for ------------------------------------------------

  /**
   * Holds a first message for a conversation that is about to be opened under `kick`:
   * it is said as soon as that conversation's agent is ready, and `done` is told.
   */
  expect(kick: string, text: string, done: Kick["done"]): void {
    this.kicks.set(kick, { text, done, gone: false });
  }

  /** Nobody waits for a first message any more: it is not said if it has not been. */
  forget(kick: string): void {
    const held = this.kicks.get(kick);
    if (held) held.gone = true;
    this.kicks.delete(kick);
    for (const chat of this.chats.values()) {
      if (chat.kick && chat.kick === held) chat.kick = null;
    }
  }

  /** What is told of a conversation, or null where it is not open. */
  about(id: string): ChatAbout | null {
    const chat = this.chats.get(id);
    if (!chat) return null;
    return {
      ...(chat.agent ? { agent: chat.agent.id, label: chat.agent.label } : {}),
      ...(chat.conv.offer.title ? { title: chat.conv.offer.title } : {}),
      ...(chat.conv.named !== null ? { named: true } : {}),
      ...(chat.cwd ? { cwd: chat.cwd } : {}),
      busy: chat.phase === "working" || chat.phase === "starting" || chat.follow?.busy === true,
      // One that follows a terminal's session takes nothing: the terminal does.
      ready: chat.phase === "ready" && chat.running !== null && chat.follow === null,
    };
  }

  /** How a conversation stands, for the sessions other plugins are told of; null where it is not open. */
  status(id: string): ChatStatus | null {
    const chat = this.chats.get(id);
    if (!chat) return null;
    return {
      phase: chat.follow && chat.phase === "ready" ? (chat.follow.busy ? "working" : "ready") : chat.phase,
      questions: chat.answers.size,
      ...(chat.turnEndedAt === undefined ? {} : { turnEndedAt: chat.turnEndedAt }),
      ...(chat.profile?.provider ? { provider: chat.profile.provider } : {}),
      blocks: chat.conv.blocks,
    };
  }

  /** Whether a conversation's running agent can list its sessions. */
  lists(id: string): boolean {
    const chat = this.chats.get(id);
    return chat !== undefined && chat.running !== null && chat.canList;
  }

  /** Says something in a conversation, by its id. */
  sendTo(id: string, text: string): void {
    const chat = this.chats.get(id);
    if (!chat) fail(ERRORS.noSession, "That conversation is not open.");
    this.sendIn(chat, { text });
  }

  // ---- what a view asks for ------------------------------------------------------

  async send(instance: string, args: SendArgs): Promise<void> {
    this.sendIn(this.of(instance), args);
  }

  /** Says something in a conversation, whichever of its views, or none, it came from. */
  private sendIn(chat: Chat, args: SendArgs): void {
    const running = chat.running;
    if (chat.follow) {
      fail(ERRORS.inUse, "A terminal has this session: say it there, or take the session over first.", {
        ...(chat.follow.pane !== undefined ? { pane: chat.follow.pane } : {}),
        kind: "terminal",
      });
    }
    if (chat.phase === "working") fail(ERRORS.busy, "The agent is still working on the last message.");
    if (!running || chat.phase !== "ready" || !chat.session) {
      fail(ERRORS.notRunning, "The agent is not running.");
    }
    const text = typeof args.text === "string" ? args.text : "";
    const atts = Array.isArray(args.atts) ? args.atts.slice(0, 20) : [];
    if (text.trim() === "" && atts.length === 0) return;
    const prompt: ContentBlock[] = [];
    // A profile's instructions go before the first thing the user says, once.
    const notes = chat.notesDue ? chat.profile?.notes : undefined;
    chat.notesDue = false;
    // Kept apart from what follows: some agents join the pieces of a message end to end.
    if (notes) prompt.push({ type: "text", text: `${notes.trimEnd()}\n\n` });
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
    if (notes) chat.conv.note(`The instructions of the profile ${chat.profile?.name ?? ""} go with this message.`, "info", now);
    chat.conv.user(text, shownAtts, now);
    chat.phase = "working";
    chat.since = now;
    this.touch(chat);
    const session = chat.session;
    const run = chat.run;
    running.client.prompt(session, prompt).then(
      ({ reason, ...took }) => {
        if (chat.run !== run) return;
        const at = Date.now();
        chat.conv.took(took);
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
    this.cancelIn(this.of(instance));
  }

  private cancelIn(chat: Chat): void {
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
    await setOne(running.client, chat.session, chat.conv, what, value);
    // A model the user picked is at hand the next time, in any chat with the agent.
    if (what === "model" && chat.agent) this.env.recent?.picked(chat.agent.id, value);
    this.touch(chat);
    this.tellOffer(chat);
  }

  /** Another agent or profile for the view: the conversation starts over with it. */
  async choose(instance: string, agent: string | undefined, profile: string | undefined): Promise<void> {
    const chat = this.of(instance);
    const config = await this.env.config();
    const picked = profileOf(config, profile);
    const wanted = picked?.agent ?? agent;
    const def = agentsOf(config).find((one) => one.id === wanted);
    if (!def) fail(ERRORS.unknown, "There is no such agent.");
    this.stop(chat, "another agent was chosen");
    this.stopFollow(chat);
    chat.agent = def;
    chat.profile = picked;
    chat.signIn = null;
    chat.signInWith = undefined;
    chat.session = undefined;
    chat.notesDue = false;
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
    this.again(chat, fresh, "the conversation was started again");
  }

  /** Sets one of the agent's own options that is not its mode, model or effort. */
  async setOption(instance: string, id: string, value: string | boolean): Promise<void> {
    const chat = this.of(instance);
    const running = chat.running;
    if (!running || !chat.session) fail(ERRORS.notRunning, "The agent is not running.");
    const option = chat.conv.offer.options.find((one) => one.id === id);
    if (!option) fail(ERRORS.unknown, "This agent has no such option.");
    const fits =
      option.type === "boolean"
        ? typeof value === "boolean"
        : typeof value === "string" && (option.choices ?? []).some((choice) => choice.id === value);
    if (!fits) fail("invalid", `That is not a value ${option.name} takes.`);
    let options: Awaited<ReturnType<typeof running.client.setConfig>>;
    try {
      options = await running.client.setConfig(chat.session, id, value);
    } catch (error) {
      fail(ERRORS.protocol, `The agent did not take that: ${messageOf(error)}`);
    }
    if (options) {
      chat.conv.config(options);
    } else {
      // The agent did not say how its options stand now: the one that was set is shown so.
      chat.conv.offer.options = chat.conv.offer.options.map((one) => (one.id === id ? { ...one, value } : one));
      chat.conv.offerChanged = true;
    }
    this.touch(chat);
  }

  /**
   * Signs in by one of the ways the agent named. A way the agent does itself starts the
   * conversation again and asks it there; one done in a terminal gives back what the
   * terminal is to run, and `signedIn` is told how that ended.
   */
  async signIn(instance: string, id: string): Promise<TerminalSignIn | null> {
    const chat = this.of(instance);
    const agent = chat.agent;
    const known = chat.signIn;
    const method = known?.methods.find((one) => one.id === id && usable(one));
    if (!agent?.acp || !known || !method) fail(ERRORS.unknown, "That way of signing in is not offered any more.");
    if (byAgent(method)) {
      const running = chat.running;
      if (running && chat.phase === "ready") {
        // The agent runs and is asked as it is: nothing of the conversation is touched.
        try {
          await running.client.authenticate(method.id);
        } catch (error) {
          fail(ERRORS.signIn, `Signing in did not work: ${messageOf(error)}`);
        }
        chat.conv.note("Signed in.", "info", Date.now());
        this.touch(chat);
        return null;
      }
      chat.signInWith = method.id;
      this.again(chat, false, "the user signs in");
      return null;
    }
    if (chat.phase === "working") fail(ERRORS.busy, "The agent is working. Stop it first, or wait.");
    if (!chat.cwd) fail(ERRORS.noFolder, "There is no folder to work in.");
    const command = signInCommand(known.program, agent.acp.args, method);
    return {
      chat: chat.id,
      cwd: chat.cwd,
      program: command.program,
      args: command.args,
      env: { ...(agent.env ?? {}), ...command.env },
      title: `${agent.label}: ${method.name}`.slice(0, 80),
      ...(chat.machine ? { machine: chat.machine } : {}),
    };
  }

  /** A terminal the user signed in from ended: with 0 the conversation starts again. */
  signedIn(id: string, code: number | null): void {
    const chat = this.chats.get(id);
    if (!chat || chat.phase === "working" || chat.phase === "starting") return;
    if (code === 0) {
      // The agent is started again, so that it reads what signing in left for it.
      this.again(chat, false, "the user signed in");
      return;
    }
    if (!chat.problem?.auth) {
      chat.conv.note("Signing in did not finish.", "warn", Date.now());
      this.touch(chat);
      return;
    }
    chat.problem = {
      ...chat.problem,
      hint: `Signing in did not finish${code === null ? "" : `: its program ended with code ${code}`}. Try again, or sign in another way.`,
    };
    this.touch(chat);
  }

  /**
   * Lets go of a conversation's program so that the agent's own terminal can take the
   * conversation over, and says what that needs.
   */
  async release(
    instance: string,
  ): Promise<{ chat: string; agent: AgentDef; profile: Profile | null; cwd: string; session?: string; machine?: string }> {
    const chat = this.of(instance);
    if (!chat.agent || !chat.cwd) fail(ERRORS.notRunning, "There is no agent to show in a terminal.");
    if (chat.follow) {
      fail(ERRORS.inUse, "A terminal has this session already.", {
        ...(chat.follow.pane !== undefined ? { pane: chat.follow.pane } : {}),
        kind: "terminal",
      });
    }
    if (chat.phase === "working") fail(ERRORS.busy, "The agent is working. Stop it first, or wait.");
    await this.save(chat);
    this.stop(chat, "the conversation moved to a terminal");
    // Nothing runs behind it now: if a view shows it again, the agent is started again.
    chat.phase = "choose";
    return {
      chat: chat.id,
      agent: chat.agent,
      profile: chat.profile,
      cwd: chat.cwd,
      ...(chat.machine ? { machine: chat.machine } : {}),
      // An agent keeps a conversation once something was said in it: one that is still
      // empty is not there for the terminal to go on with, and is started anew.
      ...(chat.session && canResume(chat.agent) && chat.conv.blocks.some((block) => block.t === "user")
        ? { session: chat.session }
        : {}),
    };
  }

  // ---- sessions: listing them, opening one, following one ------------------------

  /** One page of the sessions the chat's agent keeps, each with where it is open now. */
  async sessions(instance: string, scope: SessionScope, cursor?: string): Promise<SessionPage> {
    const chat = this.of(instance);
    const agent = chat.agent;
    const running = chat.running;
    if (!agent || !running) fail(ERRORS.notRunning, "The agent is not running.");
    if (!running.client.canList) fail(ERRORS.unknown, `${agent.label} cannot list its sessions.`);
    const folder = scope === "folder" ? chat.cwd : undefined;
    let page: Awaited<ReturnType<typeof running.client.listSessions>>;
    try {
      page = await running.client.listSessions(folder, cursor);
    } catch (error) {
      fail(ERRORS.protocol, `${agent.label} did not list its sessions: ${messageOf(error)}`);
    }
    const held = holdersOf(agent.id, await this.holds(), await this.terminalsOf(agent.id), chat.id);
    return {
      rows: page.sessions.map((one) => {
        const holder = held.get(one.sessionId);
        return {
          id: one.sessionId,
          cwd: one.cwd,
          ...(typeof one.title === "string" && one.title.trim() !== "" ? { title: one.title.trim().slice(0, 200) } : {}),
          ...(typeof one.updatedAt === "string" ? { updatedAt: one.updatedAt } : {}),
          ...(one.sessionId === chat.session ? { current: true } : {}),
          ...(holder ? { holder } : {}),
        };
      }),
      ...(page.next !== undefined ? { next: page.next } : {}),
      ...(folder !== undefined ? { folder } : {}),
    };
  }

  /**
   * Opens one of the agent's sessions in the chat. One that another chat has is shown
   * from that chat: its id is given back for the view to go to. One that a terminal has is
   * only followed. Any other is opened in the chat's place, its agent giving it again.
   * `stop` lets a turn that is under way be stopped for it.
   *
   * A chat that other views show as well stays as it is for them: the view is given a
   * chat of its own for the other session, whose id it goes to.
   */
  async openPast(instance: string, session: string, cwd: string, how: OpenHow, stop: boolean): Promise<{ chat?: string }> {
    const chat = this.of(instance);
    const agent = chat.agent;
    if (!agent) fail(ERRORS.notRunning, "No agent was chosen.");
    if (!/^[A-Za-z0-9._:-]{1,128}$/.test(session) || cwd === "") fail("invalid", "That is not a session of the agent's.");
    if (session === chat.session && (chat.follow === null) === (how !== "follow")) return {};
    const alone = [...chat.views].every((view) => view === instance);
    const held = holdersOf(agent.id, await this.holds(), await this.terminalsOf(agent.id), chat.id).get(session);
    if (held?.kind === "chat") {
      if (held.chat === undefined) return {};
      if (alone) await this.stopTurn(chat, stop);
      return { chat: held.chat };
    }
    if (how === "share") fail(ERRORS.unknown, "That session is not open in another chat any more.");
    if (held?.kind === "terminal" && how !== "follow") {
      fail(ERRORS.inUse, "A terminal has that session: go to it, or follow it here.", {
        ...(held.pane !== undefined ? { pane: held.pane } : {}),
        kind: "terminal",
      });
    }
    if (!alone) {
      const own = this.make(this.newId());
      own.agent = agent;
      own.profile = chat.profile;
      own.machine = chat.machine;
      own.loaded = true;
      this.takeSession(own, session, cwd);
      if (held?.kind === "terminal") own.follow = following(held.pane, held.title);
      this.chats.set(own.id, own);
      this.attach(own, instance);
      void this.start(own);
      return { chat: own.id };
    }
    await this.stopTurn(chat, stop);
    if (held?.kind === "terminal") this.enterFollow(chat, session, cwd, held.pane, held.title);
    else this.switchTo(chat, session, cwd);
    return {};
  }

  /** The pane of the terminal whose session a view's chat follows, while one has it. */
  followed(instance: string): string | undefined {
    const id = this.shown.get(instance);
    const chat = id === undefined ? undefined : this.chats.get(id);
    return chat?.follow?.pane;
  }

  /**
   * Goes on with a followed session in the chat. While a terminal still has it that is
   * refused, unless `force` says the terminal was ended for it. The agent opens the
   * session again from what was kept of it, since its program read it only when it
   * first did.
   */
  async continueHere(instance: string, force = false): Promise<void> {
    const chat = this.of(instance);
    const follow = chat.follow;
    if (!follow) return;
    if (!force && !follow.ended && follow.pane !== undefined) {
      fail(ERRORS.inUse, "A terminal still has this session.", { pane: follow.pane, kind: "terminal" });
    }
    await this.goOn(chat);
  }

  /** The chat that follows a session of the agent in a terminal, if one does. */
  followerOf(agent: string, session: string): string | undefined {
    for (const chat of this.chats.values()) {
      if (chat.follow && chat.agent?.id === agent && chat.session === session) return chat.id;
    }
    return undefined;
  }

  /**
   * A chat that followed a session goes on with it: the agent gives it again, in the
   * program the chat has where it can. `session` is the one to go on with, where the
   * terminal went to another.
   */
  private async goOn(chat: Chat, session?: string): Promise<void> {
    if (!chat.follow) return;
    const running = chat.running;
    const before = chat.session;
    const keep = running !== null && chat.phase === "ready";
    this.stopFollow(chat);
    if (session !== undefined && session !== before && chat.cwd !== undefined) this.takeSession(chat, session, chat.cwd);
    // What the agent gives again is the conversation, and not what was read of it.
    chat.fromTerminal = true;
    if (!keep) {
      this.again(chat, false, "the session is gone on with here");
      return;
    }
    // Nothing is said in it until the agent has given it again.
    const run = chat.run;
    chat.phase = "starting";
    this.touch(chat);
    if (before !== undefined && running.client.canClose) await running.client.closeSession(before).catch(() => {});
    if (chat.run === run) await this.openOn(chat, run, []);
  }

  /**
   * The chat a view showed went to a terminal: its other views follow the session there.
   * `except` is the view that went, which its pane takes away.
   */
  followTerminal(id: string, session: string | undefined, pane: string, title: string | undefined, except: string): void {
    const chat = this.chats.get(id);
    if (!chat || !chat.agent || !session || ![...chat.views].some((view) => view !== except)) return;
    this.stop(chat, "the session went to a terminal");
    this.stopFollow(chat);
    chat.follow = following(pane, title);
    chat.session = session;
    chat.kick = null;
    chat.phase = "choose";
    chat.problem = undefined;
    this.touch(chat);
    void this.start(chat);
  }

  /** The chats whose agent has a session open, or is opening it, with the panes that show them. */
  async holds(): Promise<ChatHold[]> {
    const live = [...this.chats.values()].filter(
      (chat) => chat.agent && chat.session && (chat.running !== null || chat.phase === "starting"),
    );
    if (live.length === 0) return [];
    const panes = new Map<string, string>();
    for (const one of await lume.views.instances(VIEWS.chat).catch(() => [])) {
      if (typeof one.pane === "string") panes.set(one.instance, one.pane);
    }
    return live.map((chat) => ({
      chat: chat.id,
      agent: (chat.agent as AgentDef).id,
      session: chat.session as string,
      panes: [...chat.views].flatMap((view) => {
        const pane = panes.get(view);
        return pane === undefined ? [] : [pane];
      }),
      ...(chat.conv.offer.title ? { title: chat.conv.offer.title } : {}),
      follows: chat.follow !== null,
    }));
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

  /** A chat with that agent whose program has the session open, is opening it, or follows it. */
  private liveWith(agent: string | undefined, session: string | undefined): Chat | undefined {
    if (agent === undefined || session === undefined) return undefined;
    for (const chat of this.chats.values()) {
      if (chat.agent?.id === agent && chat.session === session && (chat.running !== null || chat.phase === "starting")) {
        return chat;
      }
    }
    return undefined;
  }

  private async terminalsOf(agent: string): Promise<readonly TerminalHold[]> {
    return (await this.env.terminals?.(agent).catch(() => [])) ?? [];
  }

  /** The terminal that runs the agent on the session, if one does. */
  private async terminalWith(agent: string, session: string): Promise<TerminalHold | undefined> {
    return (await this.terminalsOf(agent)).find((one) => one.session === session);
  }

  /** A turn that is under way is stopped for what was asked, where that was let; refused otherwise. */
  private async stopTurn(chat: Chat, stop: boolean): Promise<void> {
    if (chat.phase !== "working") return;
    if (!stop) fail(ERRORS.busy, "The agent is working. Stop it first, or wait.");
    this.cancelIn(chat);
    const until = Date.now() + STOP_WAIT_MS;
    while (chat.phase === "working" && Date.now() < until) {
      await new Promise<void>((resolve) => lume.timers.setTimeout(() => resolve(), 100));
    }
    // One that does not stop is ended with its program, which is started again after.
    if (chat.phase === "working") this.stop(chat, "its turn did not stop");
  }

  /** The chat takes another session: nothing of what it showed stays. */
  private takeSession(chat: Chat, session: string, cwd: string): void {
    chat.session = session;
    chat.cwd = cwd;
    chat.fromTerminal = false;
    chat.notesDue = false;
    chat.turnEndedAt = undefined;
    chat.problem = undefined;
    const kick = chat.kick;
    chat.kick = null;
    if (kick && !kick.gone) kick.done(false, "Another session was opened in the chat.");
    chat.conv = new Conversation();
    chat.conv.reset();
  }

  /**
   * Opens another of the agent's sessions in the chat, its agent giving it again. The
   * agent that runs is kept, and let go of the session it had.
   */
  private switchTo(chat: Chat, session: string, cwd: string): void {
    const running = chat.running;
    const before = chat.session;
    const keep = running !== null && chat.phase === "ready";
    this.stopFollow(chat);
    this.takeSession(chat, session, cwd);
    if (!keep) {
      this.again(chat, false, "another session was opened");
      return;
    }
    const run = chat.run;
    chat.phase = "starting";
    this.touch(chat);
    void (async () => {
      // The session it had is let go of first: a session it still had would be given
      // again as its program last read it.
      if (before !== undefined && running.client.canClose) await running.client.closeSession(before).catch(() => {});
      if (chat.run === run) await this.openOn(chat, run, []);
    })();
  }

  /** Follows a session that a terminal has: it is read, and read again as it changes. */
  private enterFollow(chat: Chat, session: string, cwd: string, pane: string | undefined, title: string | undefined): void {
    const running = chat.running;
    const before = chat.session;
    const keep = running !== null && chat.phase === "ready";
    this.stopFollow(chat);
    this.takeSession(chat, session, cwd);
    chat.follow = following(pane, title);
    if (!keep) {
      this.again(chat, false, "a session is followed");
      return;
    }
    const run = chat.run;
    chat.phase = "starting";
    this.touch(chat);
    void (async () => {
      if (before !== undefined && running.client.canClose) await running.client.closeSession(before).catch(() => {});
      if (chat.run === run) await this.readFollowed(chat, run, true);
    })();
  }

  private stopFollow(chat: Chat): void {
    const follow = chat.follow;
    if (follow && follow.timer !== null) lume.timers.clearTimeout(follow.timer);
    chat.follow = null;
    chat.sink = null;
  }

  /**
   * Reads a followed session as it stands: the agent gives it whole into a copy, and the
   * conversation takes what changed from that, so that what is shown does not flicker.
   */
  private async readFollowed(chat: Chat, run: number, first: boolean): Promise<void> {
    const follow = chat.follow;
    const running = chat.running;
    const agent = chat.agent;
    const session = chat.session;
    const cwd = chat.cwd;
    if (!follow || !running || !agent || session === undefined || cwd === undefined || follow.reading) return;
    if (!running.client.canLoad) {
      follow.problem = `${agent.label} cannot give a session again as it goes on, so it cannot be followed here.`;
      if (first) chat.phase = "ready";
      this.touch(chat);
      return;
    }
    follow.reading = true;
    follow.due = false;
    // When it last changed is taken before it is read: a change made while it is read is
    // a change still to be read.
    const stamp = await this.stampOf(chat, running, session);
    if (chat.run !== run || chat.follow !== follow) return;
    if (stamp !== undefined) follow.seen = stamp;
    const sink = new Conversation();
    chat.sink = sink;
    try {
      const setup = await running.client.loadSession(session, cwd);
      if (chat.run !== run || chat.follow !== follow) return;
      const now = Date.now();
      sink.finishWriting(now);
      // It is at work while what it shows changes: a session the agent only says changed,
      // as when it was opened to be read, is not.
      if (chat.conv.adopt(sink.blocks, now) && !first) follow.changedAt = now;
      const title = sink.offer.title;
      if (title) chat.conv.agentSaid(title);
      if (first) {
        chat.conv.setup(setup);
        chat.phase = "ready";
        this.env.opened?.(chat.id);
      }
      follow.problem = undefined;
    } catch (error) {
      if (chat.run !== run || chat.follow !== follow) return;
      follow.problem = `The session could not be read: ${messageOf(error)}`;
      if (first) chat.phase = "ready";
    } finally {
      if (chat.sink === sink) chat.sink = null;
      if (chat.run === run) follow.reading = false;
      follow.readAt = Date.now();
    }
    this.touch(chat);
    if (first) this.watch(chat, run);
  }

  /** When the agent says a session last changed, where it lists it among its newest. */
  private async stampOf(chat: Chat, running: Link, session: string): Promise<string | undefined> {
    if (!running.client.canList) return undefined;
    try {
      const row = (await running.client.listSessions(chat.cwd)).sessions.find((one) => one.sessionId === session);
      return typeof row?.updatedAt === "string" ? row.updatedAt : undefined;
    } catch {
      return undefined;
    }
  }

  /** Looks at a followed session again in a while, and so on while it is followed. */
  private watch(chat: Chat, run: number): void {
    const follow = chat.follow;
    if (!follow) return;
    if (follow.timer !== null) lume.timers.clearTimeout(follow.timer);
    follow.timer = lume.timers.setTimeout(() => {
      follow.timer = null;
      void this.look(chat, run)
        .catch(() => {})
        .finally(() => {
          if (chat.follow === follow && chat.run === run && !follow.ended) this.watch(chat, run);
        });
    }, FOLLOW_MS);
  }

  /**
   * Whether a followed session changed, and how its terminal stands: it is read again
   * when it changed, and once more when no terminal has it any more.
   */
  private async look(chat: Chat, run: number): Promise<void> {
    const follow = chat.follow;
    const running = chat.running;
    const agent = chat.agent;
    const session = chat.session;
    // Nobody looks at it now: it is looked at again once a view shows it.
    if (!follow || !running || !agent || session === undefined || chat.run !== run || follow.reading || chat.views.size === 0) {
      return;
    }
    const before = JSON.stringify(this.followMeta(follow));
    const hold = await this.terminalWith(agent.id, session);
    if (chat.follow !== follow || chat.run !== run) return;
    let due = follow.due;
    if (hold) {
      follow.pane = hold.pane;
      if (hold.title !== undefined) follow.title = hold.title;
    } else if (!follow.ended) {
      // The terminal ended, or went to another session: what it left is read once more.
      follow.ended = true;
      follow.pane = undefined;
      due = true;
    }
    const stamp = await this.stampOf(chat, running, session);
    if (chat.follow !== follow || chat.run !== run) return;
    const now = Date.now();
    if (stamp !== undefined) {
      if (stamp !== follow.seen) due = true;
    } else if (hold?.busy === true && now - follow.readAt >= READ_GAP_MS) {
      // An agent that does not say when a session changed is read while it works.
      due = true;
    }
    if (follow.problem !== undefined && now - follow.readAt >= READ_GAP_MS) due = true;
    follow.busy = !follow.ended && (hold?.busy === true || now - follow.changedAt < BUSY_MS);
    follow.waiting = !follow.ended && hold?.waiting === true;
    if (due && (follow.ended || now - follow.readAt >= READ_GAP_MS)) {
      await this.readFollowed(chat, run, false);
    } else if (due) {
      follow.due = true;
    }
    if (JSON.stringify(this.followMeta(follow)) !== before) this.touch(chat);
  }

  private make(id: string): Chat {
    return {
      id,
      agent: null,
      profile: null,
      cwd: undefined,
      machine: undefined,
      session: undefined,
      fromTerminal: false,
      terminalStarted: undefined,
      conv: new Conversation(),
      phase: "choose",
      problem: undefined,
      images: false,
      since: undefined,
      turnEndedAt: undefined,
      running: null,
      starting: null,
      run: 0,
      signIn: null,
      signInWith: undefined,
      notesDue: false,
      kick: null,
      views: new Set(),
      answers: new Map(),
      sent: "",
      flushTimer: null,
      lingerTimer: null,
      saveTimer: null,
      loaded: false,
      canList: false,
      follow: null,
      sink: null,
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
    const profile = profileOf(config, state.profile ?? kept?.profile);
    const wanted = state.agent ?? kept?.agent ?? profile?.agent;
    chat.agent = agents.find((agent) => agent.id === wanted) ?? null;
    chat.profile = profile;
    // A folder of a distribution is kept with it: one is never taken without the other.
    const there =
      state.cwd !== undefined
        ? state.machine
        : kept?.cwd !== undefined
          ? kept.machine
          : workspace.root !== undefined
            ? workspace.machine
            : undefined;
    chat.cwd = state.cwd ?? kept?.cwd ?? workspace.root ?? (await this.env.folder());
    chat.machine = there;
    chat.session = state.session ?? kept?.session;
    chat.fromTerminal = state.fromTerminal === true;
    chat.terminalStarted = chat.fromTerminal && typeof state.terminalStarted === "number" ? state.terminalStarted : undefined;
    chat.notesDue = kept?.notesDue === true;
    if (kept && Array.isArray(kept.blocks)) chat.conv = new Conversation(kept.blocks);
    if (kept?.title) chat.conv.agentSaid(kept.title);
    if (kept?.named) chat.conv.name(kept.named);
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
    if (!chat.loaded || (chat.conv.blocks.length === 0 && !chat.session && chat.conv.named === null)) return;
    let blocks = chat.conv.blocks.map(settled);
    let text = "";
    for (;;) {
      const kept: Kept = {
        ...(chat.agent ? { agent: chat.agent.id } : {}),
        ...(chat.profile ? { profile: chat.profile.id } : {}),
        ...(chat.cwd ? { cwd: chat.cwd } : {}),
        ...(chat.machine ? { machine: chat.machine } : {}),
        ...(chat.session ? { session: chat.session } : {}),
        ...(chat.conv.agentTitle ? { title: chat.conv.agentTitle } : {}),
        ...(chat.conv.named !== null ? { named: chat.conv.named } : {}),
        ...(chat.notesDue ? { notesDue: true } : {}),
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

  private async choices(machine: string | undefined): Promise<Choices> {
    const config = await this.env.config();
    const workspace = await this.env.workspace();
    const agents = agentsOf(config).filter((agent) => enabled(config, workspace.key, agent.id));
    const found = await Promise.all(agents.map((agent) => this.env.found(agent, machine)));
    return {
      agents: agents.map((agent, index) => ({ id: agent.id, label: agent.label, found: found[index] as Found })),
      profiles: config.profiles.filter((profile) => agents.some((agent) => agent.id === profile.agent)),
    };
  }

  private meta(chat: Chat): Meta {
    const offer = chat.conv.offer;
    const recent = chat.agent ? (this.env.recent?.of(chat.agent.id) ?? []).filter((id) => offer.models.some((one) => one.id === id)) : [];
    return {
      phase: chat.phase,
      ...(chat.agent
        ? { agent: { id: chat.agent.id, label: chat.agent.label, canTerminal: chat.agent.tui.program !== "" } }
        : {}),
      ...(chat.cwd ? { cwd: chat.cwd } : {}),
      ...(chat.session ? { session: chat.session } : {}),
      ...(offer.title ? { title: offer.title } : {}),
      modes: offer.modes.map((mode) => ({ ...mode, kind: modeKind(chat.agent?.id, mode.id, mode.name) })),
      ...(offer.mode !== undefined ? { mode: offer.mode } : {}),
      models: offer.models,
      ...(offer.model !== undefined ? { model: offer.model } : {}),
      ...(recent.length > 0 ? { recent } : {}),
      efforts: offer.efforts,
      ...(offer.effort !== undefined ? { effort: offer.effort } : {}),
      options: offer.options,
      ...(chat.running && chat.signIn && !chat.problem ? { signIn: chat.signIn.shown } : {}),
      commands: offer.commands,
      ...(offer.usage ? { usage: offer.usage } : {}),
      images: chat.images,
      ...(chat.problem ? { problem: chat.problem } : {}),
      ...(chat.phase === "working" && chat.since !== undefined ? { since: chat.since } : {}),
      ...(chat.running && chat.canList ? { canList: true } : {}),
      ...(chat.follow ? { follow: this.followMeta(chat.follow) } : {}),
    };
  }

  private followMeta(follow: Following): Follow {
    return {
      ...(follow.pane !== undefined ? { pane: follow.pane } : {}),
      ...(follow.title !== undefined ? { title: follow.title } : {}),
      busy: follow.busy,
      ...(follow.waiting ? { waiting: true } : {}),
      ended: follow.ended,
      ...(follow.problem !== undefined ? { problem: follow.problem } : {}),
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
      choices: await this.choices(chat.machine),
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
    this.env.changed?.();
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
    if (chat.phase === "working") chat.turnEndedAt = Date.now();
    chat.phase = chat.running ? "ready" : "stopped";
    chat.since = undefined;
    this.touch(chat);
  }

  private stop(chat: Chat, why: string): void {
    const running = chat.running;
    const starting = chat.starting;
    chat.run += 1;
    chat.running = null;
    chat.starting = null;
    for (const answer of chat.answers.values()) answer({ outcome: "cancelled" });
    chat.answers.clear();
    if (chat.phase === "working") chat.conv.endTurn(Date.now(), true);
    chat.since = undefined;
    // A followed session is looked at again once a program reads it again.
    const follow = chat.follow;
    if (follow) {
      if (follow.timer !== null) lume.timers.clearTimeout(follow.timer);
      follow.timer = null;
      follow.reading = false;
    }
    chat.sink = null;
    // A program that was started and has not answered yet is ended as it is.
    starting?.();
    // The agent is asked to let go of the session first, where it can be asked.
    if (running) void running.stop(why, chat.session);
  }

  private broken(chat: Chat, code: string, message: string, hint?: string, auth?: NonNullable<Meta["problem"]>["auth"]): void {
    chat.phase = "stopped";
    chat.problem = { code, message, ...(hint ? { hint } : {}), ...(auth ? { auth } : {}) };
    // What was to be said first cannot be: whoever waits for it is told why.
    const kick = chat.kick;
    chat.kick = null;
    if (kick && !kick.gone) kick.done(false, message);
    this.touch(chat);
  }

  /** Says what the conversation was opened to say, now that its agent is ready. */
  private deliverKick(chat: Chat): void {
    const kick = chat.kick;
    if (!kick || chat.phase !== "ready") return;
    chat.kick = null;
    if (kick.gone) return;
    try {
      this.sendIn(chat, { text: kick.text });
      kick.done(true);
    } catch (error) {
      kick.done(false, messageOf(error));
    }
  }

  /** The same agent again, from nothing or going on with what there was. */
  private again(chat: Chat, fresh: boolean, why: string): void {
    this.stop(chat, why);
    if (fresh) {
      this.stopFollow(chat);
      chat.session = undefined;
      chat.notesDue = false;
      chat.fromTerminal = false;
      chat.conv = new Conversation();
      chat.conv.reset();
    }
    chat.phase = "choose";
    chat.problem = undefined;
    this.touch(chat);
    void this.start(chat);
  }

  /** Starts the agent's program for a conversation and opens its session. */
  private async start(chat: Chat, asked = false): Promise<void> {
    const agent = chat.agent;
    if (!agent) return;
    chat.phase = "starting";
    chat.problem = undefined;
    this.touch(chat);
    // The profile's provider is chosen as the program starts: by what it is started with.
    const launch = chatLaunch(agent, chat.profile);
    const command = launch.command;
    if (!command) {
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
    const signInWith = chat.signInWith;
    chat.signInWith = undefined;

    let link: Link;
    try {
      link = await openLink({ ...agent, acp: command }, cwd, launch.env, chat.machine, {
        update: (session, update) => {
          if (chat.run !== run || (chat.session !== undefined && session !== chat.session)) return;
          // A session that is being read again goes to its copy first.
          if (chat.sink) {
            chat.sink.apply(update, Date.now());
            return;
          }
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
        ended: (code, said) => this.ended(chat, run, code, said),
        spawned: (kill) => {
          if (chat.run !== run) kill();
          else chat.starting = kill;
        },
      });
    } catch (error) {
      if (chat.run !== run) return;
      chat.starting = null;
      const kind = error instanceof LinkFailure ? error.kind : "failed";
      const machine = chat.machine;
      if (kind === "machine" && machine !== undefined && !asked && this.env.allowOn) {
        // The user opened the conversation there: they are asked once, and it starts if they agree.
        if (await this.env.allowOn(machine).catch(() => false)) {
          if (chat.run === run) void this.start(chat, true);
          return;
        }
      }
      if (kind === "machine") {
        this.broken(
          chat,
          ERRORS.notAllowed,
          `${agent.label} was not allowed to run in ${machine === undefined ? "that distribution" : machineName(machine)}.`,
          "Allow it in the plugin's settings view, then start it again.",
        );
      } else if (kind === "denied") {
        this.broken(
          chat,
          ERRORS.notAllowed,
          `Lume has not been allowed to run \`${command.program}\` for this plugin.`,
          "Allow it in the plugin's settings view, under the agent.",
        );
      } else if (kind === "not_found") {
        this.broken(
          chat,
          ERRORS.notInstalled,
          `\`${command.program}\` was not found ${chat.machine === undefined ? "on this machine" : `in ${machineName(chat.machine)}`}.`,
          agent.install ? `Install it with: ${agent.install}` : `Install ${agent.label}, or change its command in the settings.`,
        );
      } else if (kind === "greeting") {
        const said = error instanceof LinkFailure ? error.stderrTail : "";
        this.broken(
          chat,
          ERRORS.protocol,
          `${agent.label} did not start a conversation: ${messageOf(error)}`,
          said !== "" ? said : undefined,
        );
      } else {
        this.broken(chat, ERRORS.protocol, `${agent.label} could not be started: ${messageOf(error)}`);
      }
      return;
    }
    if (chat.run !== run) {
      void link.stop("it was started again");
      return;
    }
    chat.starting = null;
    chat.running = link;
    chat.images = link.client.takesImages;
    chat.canList = link.client.canList;
    await this.openOn(chat, run, launch.skipped, signInWith);
  }

  /**
   * Opens the conversation's session on its agent, which runs: the one it had, where the
   * agent can go on with it, or a new one. One that follows a terminal's session reads it.
   */
  private async openOn(chat: Chat, run: number, skipped: readonly Skipped[], signInWith?: string): Promise<void> {
    const link = chat.running;
    const agent = chat.agent;
    const cwd = chat.cwd;
    if (!link || !agent || cwd === undefined || chat.run !== run) return;
    if (chat.follow) {
      await this.readFollowed(chat, run, true);
      return;
    }
    const client = link.client;
    const command = chatLaunch(agent, chat.profile).command;

    try {
      const opened = await openSession(
        client,
        {
          cwd,
          ...(chat.session !== undefined ? { session: chat.session } : {}),
          fromTerminal: chat.fromTerminal,
          ...(chat.fromTerminal && chat.terminalStarted !== undefined ? { terminalStarted: chat.terminalStarted } : {}),
          label: agent.label,
          ...(signInWith !== undefined ? { signInWith } : {}),
        },
        {
          conv: chat.conv,
          session: (id) => {
            chat.session = id;
          },
          now: () => Date.now(),
          live: () => chat.run === run,
        },
      );
      if (chat.run !== run) return;
      if (opened.kind === "sign-in") {
        this.wantsSignIn(chat, agent, link, opened.methods, opened.failed);
        return;
      }
      chat.session = opened.session;
      // An agent's sign-in can run out while it runs: the ways to sign in stay at hand.
      const ways = shownMethods(link.program, command?.args ?? [], client.authMethods);
      chat.signIn = ways.length > 0 ? { program: link.program, methods: client.authMethods, shown: ways } : null;
      chat.fromTerminal = false;
      chat.conv.setup(opened.setup);
      if (link.init.agentInfo?.title && !chat.conv.offer.title) chat.conv.offerChanged = true;
      if (opened.note) chat.conv.note(opened.note, "info", Date.now());
      // Instructions are for a session that begins: one that goes on has had them.
      if (opened.how === "new") chat.notesDue = Boolean(chat.profile?.notes);
      chat.phase = "ready";
      this.touch(chat);
      this.env.opened?.(chat.id);
      await this.applyProfile(chat, skipped, opened.how === "new");
      if (chat.run !== run) return;
      this.tellOffer(chat);
      this.deliverKick(chat);
    } catch (error) {
      if (chat.run !== run) return;
      const said = link.stderr();
      this.stop(chat, "it could not be started");
      this.broken(
        chat,
        ERRORS.protocol,
        `${agent.label} did not start a conversation: ${messageOf(error)}`,
        said !== "" ? said : undefined,
      );
    }
  }

  /** The agent will not open a session until the user is signed in: the chat offers how. */
  private wantsSignIn(chat: Chat, agent: AgentDef, link: Link, methods: AuthMethod[], failed: string | undefined): void {
    const shown = shownMethods(link.program, agent.acp?.args ?? [], methods);
    chat.signIn = shown.length > 0 ? { program: link.program, methods, shown } : null;
    this.stop(chat, "the agent wants the user to sign in");
    const lines = [
      ...(failed !== undefined ? [`Signing in did not work: ${failed}`] : []),
      ...(shown.length === 0 ? [`Run \`${agent.tui.program}\` in a terminal once and sign in, then try again.`] : []),
    ];
    this.broken(
      chat,
      ERRORS.signIn,
      `${agent.label} wants you to sign in first.`,
      lines.length > 0 ? lines.join("\n") : undefined,
      shown.length > 0 ? { methods: shown } : undefined,
    );
  }

  /**
   * What a profile names is set on the agent, each thing where the agent offers it.
   * What it does not take is said in the conversation, once, when the session begins.
   */
  private async applyProfile(chat: Chat, before: readonly Skipped[], say: boolean): Promise<void> {
    const profile = chat.profile;
    const agent = chat.agent;
    const running = chat.running;
    if (!profile || !agent || !running || !chat.session) return;
    const run = chat.run;
    const skipped = await applyProfile({
      agent,
      profile,
      client: running.client,
      session: chat.session,
      conv: chat.conv,
      before,
      live: () => chat.run === run,
    });
    if (skipped === null || chat.run !== run) return;
    this.touch(chat);
    if (!say) return;
    const note = skippedNote(profile, skipped);
    if (note !== undefined) {
      chat.conv.note(note, "warn", Date.now());
      this.touch(chat);
    }
  }

  /** What the running agent offers is kept, for choosing a profile's settings from. */
  private tellOffer(chat: Chat): void {
    if (!chat.agent || !chat.running) return;
    const offer = chat.conv.offer;
    this.env.offered(chat.agent.id, chat.profile?.provider ?? "", {
      models: offer.models.map((one) => ({ id: one.id, name: one.name })),
      modes: offer.modes.map((one) => one.id),
      efforts: offer.efforts.map((one) => one.id),
    });
  }

  private ended(chat: Chat, run: number, code: number | null, said: string): void {
    if (chat.run !== run) return;
    const working = chat.phase === "working";
    this.stop(chat, "the agent's program ended");
    if (working) chat.conv.note("The agent's program ended in the middle of its answer.", "error", Date.now());
    this.broken(
      chat,
      ERRORS.protocol,
      `${chat.agent?.label ?? "The agent"}'s program ended${code === null ? "" : ` with code ${code}`}.`,
      said !== "" ? said : undefined,
    );
  }
}
