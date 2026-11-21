/**
 * JSON-RPC 2.0, one message a line, between this plugin and a program it started. It
 * knows nothing of where the lines go or come from: `feed` is given each line that
 * arrives, and `write` is called with each line to send.
 */

export interface RpcError {
  readonly code: number;
  readonly message: string;
  readonly data?: unknown;
}

/** A request the other side refused, or that went unanswered because the link ended. */
export class RpcFailure extends Error {
  readonly code: number;
  readonly data: unknown;

  constructor(error: RpcError) {
    super(error.message);
    this.name = "RpcFailure";
    this.code = error.code;
    this.data = error.data;
  }
}

/** The link ended before the answer came. */
export const CLOSED = -32000;
const METHOD_NOT_FOUND = -32601;
const INTERNAL = -32603;

type Waiting = { resolve: (value: unknown) => void; reject: (error: RpcFailure) => void };

export interface RpcHandlers {
  /** Answers a request of the other side; what it throws becomes the error sent back. */
  request(method: string, params: unknown): Promise<unknown>;
  notification(method: string, params: unknown): void;
  /** A line that was not a message, such as something a program printed by mistake. */
  stray?(line: string): void;
}

export class RpcPeer {
  private next = 1;
  private readonly waiting = new Map<number | string, Waiting>();
  private closed: RpcFailure | null = null;

  constructor(
    private readonly write: (line: string) => void,
    private readonly handlers: RpcHandlers,
  ) {}

  /** Asks the other side for something and waits for its answer. */
  request<T>(method: string, params?: unknown): Promise<T> {
    if (this.closed) return Promise.reject(this.closed);
    const id = this.next;
    this.next += 1;
    return new Promise<T>((resolve, reject) => {
      this.waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
      this.send({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
    });
  }

  /** Tells the other side something, with no answer expected. */
  notify(method: string, params?: unknown): void {
    if (this.closed) return;
    this.send({ jsonrpc: "2.0", method, ...(params === undefined ? {} : { params }) });
  }

  /** Takes one line that arrived. */
  feed(line: string): void {
    const text = line.trim();
    if (text === "") return;
    let message: unknown;
    try {
      message = JSON.parse(text);
    } catch {
      this.handlers.stray?.(line);
      return;
    }
    if (typeof message !== "object" || message === null || Array.isArray(message)) {
      this.handlers.stray?.(line);
      return;
    }
    const { id, method, params, result, error } = message as {
      id?: number | string | null;
      method?: unknown;
      params?: unknown;
      result?: unknown;
      error?: RpcError;
    };
    if (typeof method === "string") {
      if (id === undefined || id === null) {
        try {
          this.handlers.notification(method, params);
        } catch {
          // A notification has nobody to tell of a failure.
        }
        return;
      }
      this.handlers.request(method, params).then(
        (value) => this.send({ jsonrpc: "2.0", id, result: value ?? null }),
        (thrown: unknown) => {
          const failure =
            thrown instanceof RpcFailure
              ? { code: thrown.code, message: thrown.message }
              : { code: INTERNAL, message: thrown instanceof Error ? thrown.message : String(thrown) };
          this.send({ jsonrpc: "2.0", id, error: failure });
        },
      );
      return;
    }
    if (id === undefined || id === null) {
      this.handlers.stray?.(line);
      return;
    }
    const waiting = this.waiting.get(id);
    if (!waiting) return;
    this.waiting.delete(id);
    if (error && typeof error === "object") {
      waiting.reject(
        new RpcFailure({
          code: typeof error.code === "number" ? error.code : INTERNAL,
          message: typeof error.message === "string" ? error.message : "the request failed",
          data: error.data,
        }),
      );
    } else {
      waiting.resolve(result);
    }
  }

  /** The link ended: every request still waiting fails, and nothing more is sent. */
  close(reason: string): void {
    if (this.closed) return;
    this.closed = new RpcFailure({ code: CLOSED, message: reason });
    for (const waiting of this.waiting.values()) waiting.reject(this.closed);
    this.waiting.clear();
  }

  get ended(): boolean {
    return this.closed !== null;
  }

  private send(message: unknown): void {
    if (this.closed) return;
    try {
      this.write(JSON.stringify(message));
    } catch (error) {
      this.close(error instanceof Error ? error.message : String(error));
    }
  }
}

/** The error a request for something this side does not offer is answered with. */
export function unsupported(method: string): RpcFailure {
  return new RpcFailure({ code: METHOD_NOT_FOUND, message: `${method} is not offered` });
}
