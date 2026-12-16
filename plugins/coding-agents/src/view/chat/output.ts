/** What a command printed, made ready to show as lines in a chat. */

/** A terminal's colours and cursor moves, which a chat draws none of. */
const ESCAPES = /\u001b\[[0-?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)|\u001b[@-Z\\-_]/g;

/**
 * What a command printed, as lines: agents send it fenced (Claude Code as a "console"
 * block), which a chat shows as the output it is, not as a code block in an answer.
 */
export function outputLines(text: string): string {
  const fenced = /^(`{3,})[^\n`]*\n([\s\S]*?)\n?\1\s*$/.exec(text.trim());
  // A line written over with a carriage return (a progress bar) shows as it was left.
  return (fenced ? (fenced[2] ?? "") : text)
    .replace(ESCAPES, "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.slice(line.lastIndexOf("\r") + 1))
    .join("\n");
}
