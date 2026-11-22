// What the plugin's code asks of the application to run a program and talk to it, done
// with Node's own: enough of `lume` for the code that starts an agent to run in a test.
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import type { Readable } from "node:stream";

class LumeError extends Error {
  constructor(
    readonly code: string,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "LumeError";
  }
}

/** A stream read piece by piece, each read waiting for the next piece or the end. */
class Reader {
  private readonly pieces: Buffer[] = [];
  private ended = false;
  private waiting: (() => void) | null = null;

  constructor(stream: Readable) {
    stream.on("data", (chunk: Buffer) => {
      this.pieces.push(chunk);
      this.wake();
    });
    stream.on("end", () => {
      this.ended = true;
      this.wake();
    });
  }

  private wake(): void {
    const waiting = this.waiting;
    this.waiting = null;
    waiting?.();
  }

  async read(max: number): Promise<string | null> {
    while (this.pieces.length === 0) {
      if (this.ended) return null;
      await new Promise<void>((resolve) => {
        this.waiting = resolve;
      });
    }
    const piece = this.pieces[0] as Buffer;
    if (piece.length <= max) this.pieces.shift();
    else this.pieces[0] = piece.subarray(max);
    return piece.subarray(0, max).toString("base64");
  }
}

export interface Started {
  readonly program: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>> | undefined;
  readonly child: ChildProcessWithoutNullStreams;
  /** Whether the plugin's code ended it, and did not leave it to end by itself. */
  killed: boolean;
}

export interface FakeLume {
  /** Every program that was started, in order. */
  readonly started: Started[];
  /** Ends whatever still runs. */
  cleanUp(): void;
}

/**
 * The next program's number. It goes on across every `lume` that is put in place, so
 * that code still letting go of one test's program cannot end the next test's.
 */
let next = 1;

/**
 * Puts a `lume` in place that runs programs for real. `programs` says what each name
 * stands for: the command and the arguments that come before the caller's. A name that
 * is not in it is not on the machine; one in `denied` may not be run.
 */
export function installLume(
  programs: Readonly<Record<string, readonly string[]>>,
  denied: readonly string[] = [],
  /** The most bytes one read gives, to cut what a program writes at awkward places. */
  readMax = 7,
): FakeLume {
  const started: Started[] = [];
  const readers = new Map<number, Reader>();
  const writers = new Map<number, ChildProcessWithoutNullStreams>();
  const exits = new Map<number, Promise<{ code?: number }>>();

  const lume = {
    LumeError,
    self: { version: "0.0.0-test" },
    timers: {
      setTimeout: (run: () => void, ms: number) => setTimeout(run, ms) as unknown as number,
      clearTimeout: (id: number) => clearTimeout(id),
    },
    log: { warn: () => {} },
    process: {
      spawn: async (program: string, args: string[] = [], options: { cwd?: string; env?: Record<string, string> } = {}) => {
        if (denied.includes(program)) throw new LumeError("denied", `${program} may not be run`);
        const command = programs[program];
        if (!command) throw new LumeError("not_found", `${program} was not found`);
        const [file, ...before] = command;
        const child = spawn(file as string, [...before, ...args], {
          cwd: options.cwd,
          env: { ...process.env, ...options.env },
        });
        const id = next;
        next += 4;
        const entry: Started = { program, args, env: options.env, child, killed: false };
        started.push(entry);
        readers.set(id + 2, new Reader(child.stdout));
        readers.set(id + 3, new Reader(child.stderr));
        writers.set(id + 1, child);
        exits.set(
          id,
          new Promise((resolve) => {
            child.on("exit", (code) => resolve(code === null ? {} : { code }));
          }),
        );
        child.stdin.on("error", () => {});
        return { process: id, stdin: id + 1, stdout: id + 2, stderr: id + 3 };
      },
      wait: (id: number) => exits.get(id) ?? Promise.reject(new LumeError("not_found", "no such process")),
      kill: async (id: number) => {
        const child = writers.get(id + 1);
        const entry = started.find((one) => one.child === child);
        if (!child || !entry) throw new LumeError("not_found", "no such process");
        entry.killed = true;
        child.kill();
      },
    },
    streams: {
      read: (stream: number, options: { max?: number } = {}) => {
        const reader = readers.get(stream);
        if (!reader) return Promise.reject(new LumeError("not_found", "no such stream"));
        return reader.read(Math.min(options.max ?? readMax, readMax));
      },
      write: (stream: number, data: string) =>
        new Promise<void>((resolve, reject) => {
          const child = writers.get(stream);
          if (!child) {
            reject(new LumeError("not_found", "no such stream"));
            return;
          }
          child.stdin.write(data, (error) => (error ? reject(error) : resolve()));
        }),
    },
  };
  (globalThis as { lume?: unknown }).lume = lume;

  return {
    started,
    cleanUp: () => {
      for (const one of started) one.child.kill();
    },
  };
}
