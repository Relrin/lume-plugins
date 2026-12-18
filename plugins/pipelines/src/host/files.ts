/**
 * Reading and writing a run's notes, on this machine and on the others its agents are
 * on. Every path is one beneath the home folder of the machine it is on: an agent is
 * told `~/…`, which every shell and every agent understands wherever it runs.
 *
 * On another machine the files are reached with `sh`, the one program the plugin asks
 * to run there. A file is written in pieces, each given as an argument, so that nothing
 * rests on a program's input reaching the other side.
 */

/** How many bytes of a file go in one piece: well within the length a command line may have. */
const PIECE = 6000;

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** A text as the bytes of UTF-8. */
export function utf8(text: string): number[] {
  const bytes: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0xfffd;
    if (code < 0x80) bytes.push(code);
    else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    else if (code < 0x10000) bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    else bytes.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
  }
  return bytes;
}

export function base64(bytes: readonly number[]): string {
  let out = "";
  for (let at = 0; at < bytes.length; at += 3) {
    const a = bytes[at] ?? 0;
    const b = bytes[at + 1];
    const c = bytes[at + 2];
    out += ALPHABET[a >> 2];
    out += ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)];
    out += b === undefined ? "=" : ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)];
    out += c === undefined ? "=" : ALPHABET[c & 63];
  }
  return out;
}

/** The pieces a text is written in on another machine, each as base64. */
export function pieces(text: string): string[] {
  const bytes = utf8(text);
  const out: string[] = [];
  for (let at = 0; at < bytes.length; at += PIECE) out.push(base64(bytes.slice(at, at + PIECE)));
  return out;
}

async function sh(machine: string, script: string, args: readonly string[]): Promise<string> {
  const ran = await lume.process.run("sh", ["-c", script, "lume", ...args], { machine, timeoutMs: 20_000 });
  if (ran.code !== 0) throw new lume.LumeError("failed", ran.stderr.trim() || `sh ended with ${String(ran.code)}`);
  return ran.stdout;
}

/**
 * What a file beneath the home folder holds, or null where there is none. `machine` is
 * left out for this machine.
 */
export async function readHome(machine: string | undefined, path: string): Promise<string | null> {
  if (machine === undefined) {
    try {
      return await lume.fs.read(`\${home}/${path}`, { maxBytes: 256 * 1024 });
    } catch (error) {
      if (error instanceof lume.LumeError && error.code === "not_found") return null;
      throw error;
    }
  }
  // A file that is not there is no failure: the agent has not written it yet.
  return (await sh(machine, 'if [ -f "$HOME/$1" ]; then head -c 262144 "$HOME/$1"; fi', [path])) || null;
}

/**
 * Writes a file beneath the home folder. On this machine its folder has to be there:
 * the plugin's code cannot make folders here, and the caller hands the text over
 * another way when this fails.
 */
export async function writeHome(machine: string | undefined, path: string, text: string): Promise<void> {
  if (machine === undefined) {
    await lume.fs.write(`\${home}/${path}`, text);
    return;
  }
  await sh(machine, 'mkdir -p "$(dirname "$HOME/$1")" && : > "$HOME/$1"', [path]);
  for (const piece of pieces(text)) {
    await sh(machine, 'printf %s "$2" | base64 -d >> "$HOME/$1"', [path, piece]);
  }
}
