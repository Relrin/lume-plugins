/**
 * Runs without a pane: a profile's agent is started, given one message, and what it
 * answers is collected as text until it is done. Whoever started a run asks for the text
 * a piece at a time by the run's ticket, and may cancel it.
 *
 * A run answers the agent's questions itself, by a rule set when it starts: it says no,
 * unless it was told that the profile decides and the profile lets edits through. An
 * agent that does not ask can still act; a run does not stand in its way.
 */

import { type AgentDef, type Config, ERRORS, type Found, type Job, type Profile } from "../shared.ts";
import type { ContentBlock, PermissionOutcome, PermissionRequest, SessionUpdate } from "./acp.ts";
import { agentsOf, enabled, profileOf, resolve } from "./agents.ts";
import { applyProfile } from "./apply.ts";
import { Conversation } from "./conversation.ts";
import { chatLaunch } from "./launch.ts";
import { type Link, LinkFailure, openLink } from "./link.ts";
import { openSession } from "./opening.ts";
import { CLOSED, RpcFailure } from "./rpc.ts";

/** How a run answers when the agent asks before it uses a tool. */
export type Allow = "deny" | "profile";

export interface RunArgs {
  /** The profile to run, by name. */
  readonly profile?: string;
  /** The kind of work whose profile is run, where no profile is named. */
  readonly job?: Job;
  readonly prompt: string;
  /** The folder to work in; the workspace's where none is given. */
  readonly cwd?: string;
  /** The distribution of WSL `cwd` is in, where it is one: the agent runs there. */
  readonly machine?: string;
  readonly allow?: Allow;
}

export interface Started {
  readonly ticket: string;
  readonly agent: string;
  readonly profile?: string;
}

export type RunState = "running" | "done" | "failed" | "cancelled";

export interface Step {
  readonly state: RunState;
  /** The text that came since the place that was asked from. */
  readonly text: string;
  /** Where the text now ends: the place to ask from next. */
  readonly at: number;
  /** Why the agent stopped, in the protocol's word, or `output_limit` or `time_limit`. */
  readonly stop?: string;
  /** The code the agent's program ended with, where it ended by itself. */
  readonly code?: number;
  /** The plugin's kind of failure, as `agents.sign-in`. */
  readonly kind?: string;
  readonly message?: string;
}

/** What runs need of the rest of the plugin. */
export interface RunEnv {
  config(): Promise<Config>;
  /** The workspace in use; `machine` is the distribution of WSL its folder is in, where it is one. */
  workspace(): Promise<{ key: string; name: string; root?: string; machine?: string }>;
  found(agent: AgentDef, machine?: string): Promise<Found>;
  /** A folder to work in when neither the caller nor the workspace names one. */
  folder(): Promise<string | undefined>;
}

/** What a run is held to. A test may set them lower. */
export interface Limits {
  /** The most runs under way at once. */
  readonly live: number;
  /** How long a run may take, start to end. */
  readonly wallMs: number;
  /** The most text a run collects, in characters. */
  readonly textMax: number;
  /** How long one ask for more text is held open. */
  readonly holdMs: number;
  /** How long a run that ended is kept for its text to be read. */
  readonly keepMs: number;
  /** The most text one ask gives back. */
  readonly pieceMax: number;
  /** The most a prompt may hold, in characters. */
  readonly promptMax: number;
}

export const LIMITS: Limits = {
  live: 3,
  wallMs: 10 * 60_000,
  textMax: 1024 * 1024,
  holdMs: 20_000,
  keepMs: 2 * 60_000,
  pieceMax: 60_000,
  promptMax: 512 * 1024,
};

/** How long text is let gather before an ask that waited for it is answered. */
const GATHER_MS = 60;

interface Run {
  readonly ticket: string;
  readonly allow: Allow;
  readonly profile: Profile | null;
  state: RunState;
  text: string;
  stop: string | undefined;
  code: number | undefined;
  kind: string | undefined;
  message: string | undefined;
  link: Link | null;
  /** Ends a program that was started and has not answered yet. */
  starting: (() => void) | null;
  session: string | undefined;
  /** The agent's questions that are being answered. */
  asking: boolean;
  waiters: Set<() => void>;
  wallTimer: number | null;
  dropTimer: number | null;
}

function fail(code: string, message: string, data?: unknown): never {
  throw new lume.LumeError(code, message, data);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * The answer to an agent's question by a run's rule: the option that says no once, or
 * else that the question was dropped; the option that says yes once only where the run
 * leaves it to a profile that lets edits through.
 */
export function answerFor(request: PermissionRequest, allow: Allow, profile: Profile | null): PermissionOutcome {
  const options = Array.isArray(request.options) ? request.options : [];
  if (allow === "profile" && profile?.mode === "auto") {
    const yes = options.find((option) => option.kind === "allow_once");
    if (yes) return { outcome: "selected", optionId: yes.optionId };
  }
  const no = options.find((option) => option.kind === "reject_once");
  return no ? { outcome: "selected", optionId: no.optionId } : { outcome: "cancelled" };
}

export class Runs {
  private readonly runs = new Map<string, Run>();
  private serial = 0;

  constructor(
    private readonly env: RunEnv,
    private readonly limits: Limits = LIMITS,
  ) {}

  /** How many runs are under way. */
  get live(): number {
    let count = 0;
    for (const run of this.runs.values()) if (run.state === "running") count += 1;
    return count;
  }

  /**
   * Starts a run and gives its ticket at once. What goes wrong with what was asked for
   * is thrown here; what goes wrong with the agent is the run's own end.
   */
  async start(args: RunArgs): Promise<Started> {
    const prompt = typeof args.prompt === "string" ? args.prompt : "";
    if (prompt.trim() === "") fail("invalid", "A run has a prompt.");
    if (prompt.length > this.limits.promptMax) fail("too_large", "That is more than a run is given at once.");
    const workspace = await this.env.workspace();
    const named = typeof args.cwd === "string" && args.cwd !== "" ? args.cwd : undefined;
    // A folder is taken with the machine it is on, never without it.
    const machine = named !== undefined ? args.machine : workspace.root !== undefined ? workspace.machine : undefined;
    const picked = await this.pick(args, machine);
    const cwd = named ?? workspace.root ?? (await this.env.folder());
    if (!cwd) fail(ERRORS.noFolder, "There is no folder to work in: name one, or set the workspace's folder.");
    // Counted last, with nothing awaited after: two that start together are both counted.
    if (this.live >= this.limits.live) {
      fail(ERRORS.busy, `${this.limits.live} runs are under way already. Wait for one to end.`);
    }
    this.serial += 1;
    const run: Run = {
      ticket: `r${Date.now().toString(36)}${this.serial.toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`,
      allow: args.allow === "profile" ? "profile" : "deny",
      profile: picked.profile,
      state: "running",
      text: "",
      stop: undefined,
      code: undefined,
      kind: undefined,
      message: undefined,
      link: null,
      starting: null,
      session: undefined,
      asking: false,
      waiters: new Set(),
      wallTimer: null,
      dropTimer: null,
    };
    this.runs.set(run.ticket, run);
    run.wallTimer = lume.timers.setTimeout(() => {
      run.wallTimer = null;
      this.finish(run, "failed", {
        stop: "time_limit",
        message: `The run was stopped: it took longer than ${Math.round(this.limits.wallMs / 60_000)} minutes.`,
      });
    }, this.limits.wallMs);
    void this.go(run, picked.agent, cwd, machine, prompt);
    return { ticket: run.ticket, agent: picked.agent.id, ...(picked.profile ? { profile: picked.profile.id } : {}) };
  }

  /**
   * The text of a run since `after`, held open a while when there is none yet and the
   * run goes on. With `cancel` the run is stopped first.
   */
  async step(ticket: string, after = 0, cancel = false): Promise<Step> {
    const run = this.runs.get(ticket);
    if (!run) fail("not_found", "There is no such run: it never was, or it ended a while ago.");
    if (cancel) this.finish(run, "cancelled", {});
    const from = Math.max(0, Math.min(Number.isFinite(after) ? Math.floor(after) : 0, run.text.length));
    if (run.state === "running" && run.text.length <= from) {
      await new Promise<void>((resolve) => {
        let timer: number | null = null;
        const wake = () => {
          run.waiters.delete(wake);
          if (timer !== null) lume.timers.clearTimeout(timer);
          resolve();
        };
        timer = lume.timers.setTimeout(() => {
          timer = null;
          wake();
        }, this.limits.holdMs);
        run.waiters.add(wake);
      });
      // A word seldom comes alone: the ones right behind it go in the same answer.
      if (run.state === "running") {
        await new Promise<void>((resolve) => lume.timers.setTimeout(() => resolve(), GATHER_MS));
      }
    }
    const text = run.text.slice(from, from + this.limits.pieceMax);
    const at = from + text.length;
    // Its end is told with its last piece, not before.
    if (run.state === "running" || at < run.text.length) return { state: "running", text, at };
    return {
      state: run.state,
      text,
      at,
      ...(run.stop !== undefined ? { stop: run.stop } : {}),
      ...(run.code !== undefined ? { code: run.code } : {}),
      ...(run.kind !== undefined ? { kind: run.kind } : {}),
      ...(run.message !== undefined ? { message: run.message } : {}),
    };
  }

  /** Every run is stopped, as the plugin stops. */
  shutdown(): void {
    for (const run of this.runs.values()) {
      this.finish(run, "cancelled", { message: "The plugin was stopped." });
      if (run.dropTimer !== null) lume.timers.clearTimeout(run.dropTimer);
    }
    this.runs.clear();
  }

  // ---- inside ------------------------------------------------------------------

  /** The agent and profile a run is with, from what was asked for. */
  private async pick(args: RunArgs, machine: string | undefined): Promise<{ agent: AgentDef; profile: Profile | null }> {
    const config = await this.env.config();
    const workspace = await this.env.workspace();
    const agents = agentsOf(config).filter((agent) => enabled(config, workspace.key, agent.id));
    let agent: AgentDef | null;
    let profile: Profile | null = null;
    if (args.profile !== undefined) {
      profile = profileOf(config, args.profile);
      if (!profile) fail(ERRORS.noProfile, `There is no profile called ${args.profile}.`);
      agent = agents.find((one) => one.id === profile?.agent) ?? null;
      if (!agent) fail(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
    } else {
      const job: Job = args.job ?? "sessions";
      // Only an agent that can be talked to without its terminal can be run.
      const found = await Promise.all(agents.map((one) => this.env.found(one, machine)));
      const usable = (one: AgentDef) => {
        const at = agents.findIndex((other) => other.id === one.id);
        return one.acp !== null && at >= 0 && (found[at]?.acp === true || found[at]?.unknown === true);
      };
      const resolved = resolve(config, workspace.key, "ui", job, usable);
      if (job !== "sessions" && !resolved.profile) {
        fail(ERRORS.jobOff, "No profile is chosen for that kind of work, so it is not done.", { job });
      }
      agent = resolved.agent;
      profile = resolved.profile;
      if (!agent) fail(ERRORS.notInstalled, "There is no agent to run: none is turned on.");
    }
    if (!agent.acp) {
      fail(
        ERRORS.notInstalled,
        `${agent.label} can only be used in a terminal: it has no program set that speaks for it.`,
        agent.install ? { install: agent.install } : undefined,
      );
    }
    return { agent, profile };
  }

  private async go(run: Run, agent: AgentDef, cwd: string, machine: string | undefined, prompt: string): Promise<void> {
    const over = () => run.state !== "running";
    const launch = chatLaunch(agent, run.profile);
    const command = launch.command;
    if (!command) {
      this.finish(run, "failed", { kind: ERRORS.notInstalled, message: `${agent.label} has no program set that speaks for it.` });
      return;
    }
    const conv = new Conversation();
    let link: Link;
    try {
      link = await openLink({ ...agent, acp: command }, cwd, launch.env, machine, {
        update: (session, update) => {
          if (over() || (run.session !== undefined && session !== run.session)) return;
          this.took(run, conv, update);
        },
        permission: async (request) => (over() ? { outcome: "cancelled" } : answerFor(request, run.allow, run.profile)),
        ended: (code, said) => {
          this.finish(run, "failed", {
            ...(code === null ? {} : { code }),
            kind: ERRORS.protocol,
            message: `${agent.label}'s program ended${code === null ? "" : ` with code ${code}`}.${said !== "" ? `\n${said}` : ""}`,
          });
        },
        spawned: (kill) => {
          if (over()) kill();
          else run.starting = kill;
        },
      });
    } catch (error) {
      run.starting = null;
      const kind = error instanceof LinkFailure ? error.kind : "failed";
      const said = error instanceof LinkFailure && error.stderrTail !== "" ? `\n${error.stderrTail}` : "";
      if (kind === "denied") {
        this.finish(run, "failed", {
          kind: ERRORS.notAllowed,
          message: `Lume has not been allowed to run \`${command.program}\` for this plugin. Allow it in the plugin's settings view.`,
        });
      } else if (kind === "not_found") {
        this.finish(run, "failed", {
          kind: ERRORS.notInstalled,
          message: `\`${command.program}\` was not found on this machine.${agent.install ? ` Install it with: ${agent.install}` : ""}`,
        });
      } else {
        this.finish(run, "failed", {
          kind: ERRORS.protocol,
          message: `${agent.label} could not be started: ${messageOf(error)}${said}`,
        });
      }
      return;
    }
    run.starting = null;
    if (over()) {
      void link.stop("the run was over before its agent answered");
      return;
    }
    run.link = link;

    try {
      const opened = await openSession(
        link.client,
        { cwd, fromTerminal: false, label: agent.label },
        {
          conv,
          session: (id) => {
            run.session = id;
          },
          now: () => Date.now(),
          live: () => !over(),
        },
      );
      if (over()) return;
      if (opened.kind === "sign-in") {
        // A run cannot open a terminal to sign in from: it says how it is done.
        this.finish(run, "failed", {
          kind: ERRORS.signIn,
          message:
            `${agent.label} wants you to sign in first.` +
            (opened.failed !== undefined ? ` Signing in did not work: ${opened.failed}.` : "") +
            (agent.tui.program !== ""
              ? ` Run \`${agent.tui.program}\` in a terminal once and sign in, or open a chat with it in Lume, then run this again.`
              : " Open a chat with it in Lume and sign in there, then run this again."),
        });
        return;
      }
      run.session = opened.session;
      conv.setup(opened.setup);
      if (run.profile) {
        // A profile that lets edits through does so only where the run was told to leave
        // it to the profile: otherwise the agent is kept asking, and is told no.
        const held = run.allow === "deny" && run.profile.mode === "auto";
        await applyProfile({
          agent,
          profile: held ? { ...run.profile, mode: "ask" } : run.profile,
          client: link.client,
          session: opened.session,
          conv,
          before: launch.skipped,
          live: () => !over(),
        });
        if (over()) return;
      }
      const said: ContentBlock[] = [];
      // Kept apart from the prompt: some agents join the pieces of a message end to end.
      const notes = run.profile?.notes;
      if (notes) said.push({ type: "text", text: `${notes.trimEnd()}\n\n` });
      said.push({ type: "text", text: prompt });
      run.asking = true;
      const { reason } = await link.client.prompt(opened.session, said);
      run.asking = false;
      if (over()) return;
      if (reason === "cancelled") this.finish(run, "cancelled", { stop: reason });
      else this.finish(run, "done", { stop: reason });
    } catch (error) {
      run.asking = false;
      if (over()) return;
      // A program that ended says so itself, with its code.
      if (error instanceof RpcFailure && error.code === CLOSED) return;
      const said = link.stderr();
      this.finish(run, "failed", {
        kind: ERRORS.protocol,
        message: `${agent.label} could not finish: ${messageOf(error)}${said !== "" ? `\n${said}` : ""}`,
      });
    }
  }

  /** Something the agent said: its answer's text is kept, and what it offers followed. */
  private took(run: Run, conv: Conversation, update: SessionUpdate): void {
    const kind = update.sessionUpdate;
    if (kind === "current_mode_update" || kind === "config_option_update") {
      conv.apply(update, Date.now());
      return;
    }
    // What an agent says before it was asked anything, as it starts, is no part of the answer.
    if (kind !== "agent_message_chunk" || !run.asking) return;
    const content = (update as { content?: ContentBlock | null }).content;
    if (!content || content.type !== "text" || typeof content.text !== "string" || content.text === "") return;
    const room = this.limits.textMax - run.text.length;
    if (content.text.length <= room) {
      run.text += content.text;
      this.wake(run);
      return;
    }
    run.text += content.text.slice(0, Math.max(0, room));
    const mib = this.limits.textMax / (1024 * 1024);
    run.text += `\n[Stopped here: a run collects ${Number.isInteger(mib) ? `${mib} MiB` : `${this.limits.textMax} characters`} of text at most.]\n`;
    this.finish(run, "done", { stop: "output_limit" });
  }

  private wake(run: Run): void {
    for (const waiter of [...run.waiters]) waiter();
  }

  /** A run ends, once: its agent is let go of, and whoever waits for its text is told. */
  private finish(
    run: Run,
    state: Exclude<RunState, "running">,
    with_: { stop?: string; code?: number; kind?: string; message?: string },
  ): void {
    if (run.state !== "running") return;
    run.state = state;
    run.stop = with_.stop;
    run.code = with_.code;
    run.kind = with_.kind;
    run.message = with_.message;
    if (run.wallTimer !== null) {
      lume.timers.clearTimeout(run.wallTimer);
      run.wallTimer = null;
    }
    const link = run.link;
    const starting = run.starting;
    run.link = null;
    run.starting = null;
    starting?.();
    if (link) {
      // The turn is stopped as the protocol asks, then the session let go of and the
      // program ended.
      if (run.asking && run.session !== undefined) {
        try {
          link.client.cancel(run.session);
        } catch {
          // Its program is gone already.
        }
      }
      void link.stop(`the run ${state === "done" ? "ended" : `was ${state}`}`, run.session).catch(() => {});
    }
    this.wake(run);
    run.dropTimer = lume.timers.setTimeout(() => {
      run.dropTimer = null;
      this.runs.delete(run.ticket);
    }, this.limits.keepMs);
  }
}
