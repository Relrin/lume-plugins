/**
 * What is typed after `lume review`: a profile, and the commits to review. What is
 * typed is given to git, so it is looked at first: nothing that git could take for an
 * option, and nothing with spaces in it.
 */

export const REVIEW_USAGE = "usage: lume review [--profile <name>] [<range>]";

export type ParsedReview =
  | { ok: true; profile?: string; range?: string }
  | { ok: false; help: boolean; why: string };

/** The longest range that is taken. */
const RANGE_MAX = 256;

/** Why a range cannot be given to git, or null if it can. */
export function checkRange(range: string): string | null {
  if (range === "") return "the range is empty";
  if (range.length > RANGE_MAX) return "the range is too long";
  if (range.startsWith("-")) return `${range} is not a range of commits`;
  // Spaces, and what a terminal cannot show.
  if (/[\s\u0000-\u001f\u007f]/.test(range)) return "a range has no spaces in it";
  return null;
}

/** Whether what was typed is one commit and not the way from one to another. */
export function isSingle(range: string): boolean {
  return !range.includes("..");
}

/** The same commits for `git log`, which reads three dots as either side's own. */
export function forLog(range: string): string {
  return range.replace("...", "..");
}

/** Reads what was typed after `lume review`. */
export function parseReview(argv: readonly string[]): ParsedReview {
  let profile: string | undefined;
  let range: string | undefined;
  let plain = false;
  for (let at = 0; at < argv.length; at += 1) {
    const word = argv[at] as string;
    if (!plain && word === "--") {
      plain = true;
      continue;
    }
    if (!plain && (word === "--help" || word === "-h")) return { ok: false, help: true, why: "" };
    if (!plain && word.startsWith("-")) {
      const cut = word.indexOf("=");
      const name = cut === -1 ? word : word.slice(0, cut);
      if (name !== "--profile" && name !== "-p") {
        return { ok: false, help: false, why: `${name} is not an option of this command.` };
      }
      let value = cut === -1 ? undefined : word.slice(cut + 1);
      if (value === undefined) {
        at += 1;
        value = argv[at];
      }
      if (value === undefined || value === "") {
        return { ok: false, help: false, why: `${name} needs the name of a profile.` };
      }
      profile = value;
      continue;
    }
    if (range !== undefined) {
      return { ok: false, help: false, why: "only one range of commits is reviewed at a time." };
    }
    const wrong = checkRange(word);
    if (wrong !== null) return { ok: false, help: false, why: `${wrong}.` };
    range = word;
  }
  return {
    ok: true,
    ...(profile === undefined ? {} : { profile }),
    ...(range === undefined ? {} : { range }),
  };
}
