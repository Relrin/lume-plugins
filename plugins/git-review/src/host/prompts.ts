/**
 * What an agent is asked when it writes a commit message, a pull request or a review:
 * the changes as git shows them, and at the end the form the answer is wanted in. And
 * what is made of the answer, since an agent does not always keep to the form.
 */

/** The most of a patch an agent is given, in characters. */
export const PATCH_MAX = 200 * 1024;

/** The most of a list of commits an agent is given. */
export const LOG_MAX = 16 * 1024;

const CUT_NOTE = "[The patch was cut here: it is longer than is sent. The list of files above is complete.]";

/** A patch no longer than `max`, ended at the end of a line. */
export function capPatch(patch: string, max = PATCH_MAX): { text: string; cut: boolean } {
  if (patch.length <= max) return { text: patch, cut: false };
  const end = patch.lastIndexOf("\n", max);
  return { text: patch.slice(0, end <= 0 ? max : end + 1), cut: true };
}

/** A list of commits no longer than is sent. */
export function capLog(log: string, max = LOG_MAX): string {
  const tidy = log.trim();
  if (tidy.length <= max) return tidy;
  const end = tidy.lastIndexOf("\n", max);
  return `${tidy.slice(0, end <= 0 ? max : end)}\n[… more commits are not listed]`;
}

/** Some changes, as an agent is shown them. */
export interface Changes {
  /** Git's list of the files with how much each changed; always whole. */
  readonly stat: string;
  readonly patch: string;
  /** Git itself gave only the beginning of the patch. */
  readonly cut?: boolean;
}

function changesText(changes: Changes): string[] {
  const patch = capPatch(changes.patch);
  return [
    "Files changed:",
    changes.stat.trimEnd() === "" ? "(none listed)" : changes.stat.trimEnd(),
    "",
    "Patch:",
    patch.text.trimEnd(),
    ...(patch.cut || changes.cut === true ? [CUT_NOTE] : []),
  ];
}

const HANDS_OFF = "Do not change any file and do not run anything that changes the repository.";

/** Asks for a commit message for what is staged. */
export function commitPrompt(changes: Changes, subjects: readonly string[]): string {
  return [
    "Write the git commit message for the staged changes below.",
    "",
    "- A subject line in the imperative, 72 characters at most, with no full stop.",
    "- Where the change needs explaining: an empty line, then a short body wrapped at 72 characters that says what changed and why.",
    "- Write it the way this repository's recent commits are written, where they share a way (a prefix such as \"fix:\", capitals).",
    "- No trailers: no Co-Authored-By, no Signed-off-by, nothing about who or what wrote it.",
    `- ${HANDS_OFF} Everything needed is below.`,
    "",
    ...(subjects.length === 0
      ? []
      : ["Recent commits here:", ...subjects.map((subject) => `  ${subject}`), ""]),
    ...changesText(changes),
    "",
    "Answer with the commit message only: no introduction, no code fence, no quotation marks.",
  ].join("\n");
}

/** Asks for the title and description of a pull request. */
export function pullPrompt(
  branch: string,
  base: string,
  commits: string,
  changes: Changes,
): string {
  return [
    `Write the title and the description of a pull request that merges the branch "${branch}" into "${base}".`,
    "",
    "- The title: one line, 72 characters at most, saying what the branch does.",
    "- The description, in Markdown: what changes and why, in a few sentences or a short list; then how it was tested, if the commits say. Leave out what is not known.",
    `- ${HANDS_OFF} Everything needed is below.`,
    "",
    "Commits on the branch:",
    capLog(commits) === "" ? "(none)" : capLog(commits),
    "",
    ...changesText(changes),
    "",
    "Answer in this form and with nothing else: the first line is the title, then an empty line, then the description in Markdown.",
  ].join("\n");
}

/** Asks for a review of some changes. `what` names them: "main...HEAD", "the uncommitted changes". */
export function reviewPrompt(
  what: string,
  commits: string,
  changes: Changes,
  untracked: readonly string[] = [],
): string {
  return [
    `Review ${what} in this repository.`,
    "",
    "- Look for bugs, mistakes in the logic, cases that are not handled, and anything that would break what calls the changed code. Matters of taste come last, if at all.",
    "- You may read other files here to understand the change.",
    `- ${HANDS_OFF}`,
    "",
    ...(capLog(commits) === "" ? [] : ["Commits:", capLog(commits), ""]),
    ...changesText(changes),
    ...(untracked.length === 0
      ? []
      : ["", "New files git does not know yet (read them if they matter):", ...untracked.map((path) => `  ${path}`)]),
    "",
    "Answer in plain text for a terminal: the findings, the most serious first, each with its file and line and what to do about it; then one line saying whether this is fit to merge. If nothing is wrong, say so in a line.",
  ].join("\n");
}

/** An answer without the code fence some agents put around it. */
export function unfenced(answer: string): string {
  const text = answer.trim();
  const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(text);
  return fenced ? (fenced[1] as string).trim() : text;
}

/** A commit message as it goes into the box. */
export function tidyMessage(answer: string): string {
  return unfenced(answer)
    .split("\n")
    .map((line) => line.trimEnd())
    .join("\n");
}

/** A title without what an agent may dress it in: a heading's marks, a label, quotes. */
function bare(line: string): string {
  let title = line.trim().replace(/^#+\s*/, "").replace(/^(title|pr title)\s*:\s*/i, "");
  title = title.replace(/^\*\*(.*)\*\*$/, "$1").trim();
  const quoted = /^(["'`])(.*)\1$/.exec(title);
  return (quoted ? (quoted[2] as string) : title).trim();
}

/** The title and the description in an agent's answer: the first line, and the rest. */
export function splitAnswer(answer: string): { title: string; body: string } {
  const lines = unfenced(answer).split("\n");
  const first = lines.findIndex((line) => line.trim() !== "");
  if (first === -1) return { title: "", body: "" };
  const body = lines
    .slice(first + 1)
    .join("\n")
    .trim()
    .replace(/^(description|body)\s*:\s*\n+/i, "");
  return { title: bare(lines[first] as string), body };
}

/**
 * Asks an agent, in a chat of its own, to review some of the working tree's files and to
 * end with what it found as a list the review can put on the lines.
 */
export function reviewerPrompt(
  files: readonly string[],
  changes: Changes,
  focus: string,
  notes: string,
): string {
  return [
    `Review the uncommitted changes to ${files.length === 1 ? "this file" : `these ${files.length} files`} in this repository:`,
    ...files.map((path) => `- ${path}`),
    "",
    "- Look for bugs, mistakes in the logic, cases that are not handled, and anything that would break what calls the changed code. Matters of taste come last, if at all.",
    "- You may read other files here, and run `git diff` on these files, to understand the change.",
    `- ${HANDS_OFF}`,
    ...(focus.trim() === "" ? [] : ["", `Pay most attention to: ${focus.trim()}`]),
    ...(notes.trim() === "" ? [] : ["", "The reviewer's own notes so far:", notes.trim()]),
    "",
    ...changesText(changes),
    "",
    "Say what you found in plain words. Then end with your findings as one fenced code block marked json: a list of objects",
    '`{"path": "<one of the files above>", "line": <its line number in the new version>, "endLine": <optional last line>, "kind": "change" | "question" | "nit", "text": "<what is wrong, and what to do>"}`,',
    "the most serious first. Give an empty list, `[]`, if you found nothing.",
  ].join("\n");
}
