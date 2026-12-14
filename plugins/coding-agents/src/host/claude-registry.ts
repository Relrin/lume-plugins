/**
 * Claude Code's own list of the programs of it that run: each writes a small file named
 * after its process, `<pid>.json` in the `sessions` folder of its configuration, with
 * the session it is on. A terminal that runs Claude Code is known to be on a session by
 * it, also after the user went to another session there with `/resume`.
 *
 * The file's shape is Claude Code's and is not written down anywhere: only the fields
 * this needs are read, and a file that does not have them is passed over.
 */

/** What a program of Claude Code says of itself. */
export interface LiveRecord {
  readonly pid: number;
  readonly sessionId: string;
  readonly cwd?: string;
  /** `interactive` for one a person works in. */
  readonly kind?: string;
}

/** A process's file, as the plugin reads it. */
export function recordPath(pid: number): string {
  return `\${home}/.claude/sessions/${pid}.json`;
}

/** What a file says, or nothing where it is not such a file or names another process. */
export function parseRecord(text: string, pid: number): LiveRecord | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const session = record["sessionId"];
  if (record["pid"] !== pid || typeof session !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(session)) return null;
  return {
    pid,
    sessionId: session,
    ...(typeof record["cwd"] === "string" ? { cwd: record["cwd"] } : {}),
    ...(typeof record["kind"] === "string" ? { kind: record["kind"] } : {}),
  };
}

/** The session the program of Claude Code with that process number is on, if it says. */
export async function sessionOfProcess(pid: number): Promise<string | undefined> {
  if (!Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    return parseRecord(await lume.fs.read(recordPath(pid)), pid)?.sessionId;
  } catch {
    return undefined;
  }
}
