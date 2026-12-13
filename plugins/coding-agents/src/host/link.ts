/**
 * An agent's program, started and spoken to: the program that speaks the protocol for an
 * agent is run in a folder, what it writes is read as lines of the protocol, and what
 * is said to it is written to its input in order.
 */

import type { AgentDef } from "../shared.ts";
import { AcpClient, type Initialized, type PermissionOutcome, type PermissionRequest, type SessionUpdate } from "./acp.ts";
import { fromBase64, Lines, Utf8Decoder } from "./bytes.ts";

/** The most that is written to a program's input at once. */
const WRITE_MAX = 48_000;
/**
 * The most that is read of a program's output at once. Each piece is turned into text
 * here, a byte at a time, and a piece of the plugin's work may only take so long: an
 * agent that says a great deal at once is read in several.
 */
const READ_MAX = 4 * 1024;
/** How much of what a program wrote beside the protocol is kept, to say why it ended. */
const STDERR_KEPT = 1_200;
/** How long the agent is given to let go of its session before its program is ended. */
const CLOSE_MS = 400;

export interface LinkEvents {
  update(session: string, update: SessionUpdate): void;
  permission(request: PermissionRequest): Promise<PermissionOutcome>;
  /** The program ended by itself, after it had answered the first greeting. */
  ended(code: number | null, stderrTail: string): void;
  /** The program runs, and has not been greeted yet: `kill` ends it early. */
  spawned?(kill: () => void): void;
}

/**
 * Why a link was not made. `not_found`: none of the program's names is on the machine.
 * `denied`: the plugin may not run it. `failed`: it could not be started for another
 * reason. `greeting`: it ran, and did not answer as an agent does.
 */
export class LinkFailure extends Error {
  constructor(
    /** `machine` where the user has yet to let the plugin run programs on the machine named. */
    readonly kind: "not_found" | "denied" | "machine" | "failed" | "greeting",
    message: string,
    /** What the program wrote beside the protocol, where it ran. */
    readonly stderrTail = "",
    /** What went wrong underneath, where something did. */
    readonly reason?: unknown,
  ) {
    super(message);
    this.name = "LinkFailure";
  }
}

export interface Link {
  readonly client: AcpClient;
  readonly init: Initialized;
  /** The name the program was found under: the agent's own, or an older one. */
  readonly program: string;
  /** The last of what the program wrote beside the protocol. */
  stderr(): string;
  /** Has the agent let go of `session`, where it can, and ends the program. */
  stop(why: string, session?: string): Promise<void>;
}

function codeOf(error: unknown): string {
  return error instanceof lume.LumeError ? String(error.code) : "";
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Reads a program's output to its end, as text. */
async function pump(stream: number, take: (text: string) => void): Promise<void> {
  const decoder = new Utf8Decoder();
  try {
    for (;;) {
      const piece = await lume.streams.read(stream, { encoding: "base64", max: READ_MAX });
      if (piece === null) return;
      take(decoder.decode(fromBase64(piece)));
    }
  } catch {
    // The stream went with its program.
  }
}

/**
 * Starts an agent's protocol program in a folder and greets it. `env` is added to the
 * program's environment. With `machine`, a distribution of WSL, the program runs there
 * and `cwd` is a folder there.
 */
export async function openLink(
  agent: AgentDef,
  cwd: string,
  env: Readonly<Record<string, string>>,
  machine: string | undefined,
  on: LinkEvents,
): Promise<Link> {
  const command = agent.acp;
  if (!command) throw new LinkFailure("not_found", `${agent.label} has no program that speaks the protocol`);

  let spawned: Awaited<ReturnType<typeof lume.process.spawn>> | null = null;
  let program = command.program;
  let denied = false;
  for (const name of [command.program, ...(agent.acpFallbacks ?? [])]) {
    try {
      spawned = await lume.process.spawn(name, [...command.args], {
        cwd,
        ...(Object.keys(env).length > 0 ? { env: { ...env } } : {}),
        ...(machine === undefined ? {} : { machine }),
      });
      program = name;
      break;
    } catch (error) {
      const code = codeOf(error);
      if (code === "denied") denied = true;
      else if (code === "machine_not_allowed") throw new LinkFailure("machine", messageOf(error), "", error);
      else if (code !== "not_found" && code !== "program_missing") throw new LinkFailure("failed", messageOf(error), "", error);
    }
  }
  if (!spawned) {
    throw new LinkFailure(denied ? "denied" : "not_found", `\`${command.program}\` could not be run`);
  }

  const { process, stdin, stdout, stderr } = spawned;
  let writes: Promise<void> = Promise.resolve();
  let tail = "";
  let greeted = false;
  let stopped = false;

  const kill = () => {
    lume.process.kill(process).catch(() => {
      // It had ended by itself.
    });
  };

  const client = new AcpClient(
    (line) => {
      const text = `${line}\n`;
      writes = writes
        .then(async () => {
          for (let at = 0; at < text.length; at += WRITE_MAX) {
            await lume.streams.write(stdin, text.slice(at, at + WRITE_MAX));
          }
        })
        .catch((error: unknown) => {
          if (!stopped) client.close(`it could not be written to: ${messageOf(error)}`);
        });
    },
    { update: on.update, permission: on.permission },
  );

  const lines = new Lines();
  void pump(stdout, (text) => {
    for (const line of lines.push(text)) client.feed(line);
  });
  void pump(stderr, (text) => {
    tail = (tail + text).slice(-STDERR_KEPT);
  });
  const end = (code: number | null) => {
    client.close("the agent's program ended");
    if (greeted && !stopped) on.ended(code, tail.trim());
  };
  void lume.process.wait(process).then(
    (exit) => end(exit.code ?? null),
    () => end(null),
  );

  on.spawned?.(() => {
    stopped = true;
    client.close("it was stopped before it answered");
    kill();
  });

  let init: Initialized;
  try {
    init = await client.initialize({ name: "lume", title: "Lume", version: lume.self.version });
  } catch (error) {
    const wasStopped = stopped;
    stopped = true;
    client.close("it did not answer as an agent does");
    if (!wasStopped) kill();
    throw new LinkFailure("greeting", messageOf(error), tail.trim(), error);
  }
  greeted = true;

  return {
    client,
    init,
    program,
    stderr: () => tail.trim(),
    stop: async (why, session) => {
      if (stopped) return;
      stopped = true;
      if (session !== undefined && client.canClose && !client.rpc.ended) {
        // Asked, and not waited on for long: the program is ended either way.
        await Promise.race([
          client.closeSession(session).catch(() => {}),
          new Promise<void>((resolve) => lume.timers.setTimeout(() => resolve(), CLOSE_MS)),
        ]);
      }
      client.close(why);
      kill();
    },
  };
}
