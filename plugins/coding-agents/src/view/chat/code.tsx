/**
 * Code and changes to code, drawn by the diff library with the terminal's own colours:
 * a file's lines with their language coloured, and a change as the lines that went and
 * the lines that came, in one column or two.
 */

import { registerCustomCSSVariableTheme } from "@pierre/diffs";
import { File, MultiFileDiff, PatchDiff } from "@pierre/diffs/react";
import { useTheme } from "@lume/plugin-kit";
import { type CSSProperties, memo, useMemo } from "react";

import { Guard } from "../common.tsx";

/** The name the diff library knows the window's colours by. */
const THEME = "lume";

// The colours of code are the terminal's own, so code in a chat reads like the terminal
// beside it and follows the user's theme. Each is a variable the page already holds.
registerCustomCSSVariableTheme(THEME, {
  foreground: "var(--lume-color-text)",
  background: "var(--ca-code-bg)",
  "token-comment": "var(--lume-terminal-palette-8)",
  "token-string-expression": "var(--lume-terminal-palette-2)",
  "token-string": "var(--lume-terminal-palette-2)",
  "token-constant": "var(--lume-terminal-palette-3)",
  "token-keyword": "var(--lume-terminal-palette-5)",
  "token-parameter": "var(--lume-color-text)",
  "token-function": "var(--lume-terminal-palette-4)",
  "token-punctuation": "var(--lume-color-text-muted)",
  "token-link": "var(--lume-terminal-palette-6)",
  "token-inserted": "var(--lume-terminal-palette-2)",
  "token-deleted": "var(--lume-terminal-palette-1)",
});

const INNER_CSS = `
  :host { --diffs-gap-block: 0px; }
  [data-code] { scrollbar-width: none; }
`;

const FRAME: CSSProperties = {
  ["--diffs-font-family" as string]: "var(--lume-font-family), var(--lume-font-fallback), ui-monospace, monospace",
  ["--diffs-font-size" as string]: "12.5px",
  ["--diffs-line-height" as string]: "20px",
  ["--diffs-dark-bg" as string]: "var(--ca-code-bg)",
  ["--diffs-light-bg" as string]: "var(--ca-code-bg)",
  ["--diffs-addition-color-override" as string]: "var(--lume-color-status-success)",
  ["--diffs-deletion-color-override" as string]: "var(--lume-color-status-danger)",
  ["--diffs-modified-color-override" as string]: "var(--lume-color-status-info)",
};

/** The file names the languages of fenced code go by, for the library to tell them. */
const EXTENSIONS: Record<string, string> = {
  js: "js",
  javascript: "js",
  jsx: "jsx",
  ts: "ts",
  typescript: "ts",
  tsx: "tsx",
  json: "json",
  jsonc: "jsonc",
  html: "html",
  css: "css",
  scss: "scss",
  md: "md",
  markdown: "md",
  rust: "rs",
  rs: "rs",
  python: "py",
  py: "py",
  go: "go",
  c: "c",
  cpp: "cpp",
  "c++": "cpp",
  java: "java",
  kotlin: "kt",
  swift: "swift",
  ruby: "rb",
  rb: "rb",
  php: "php",
  sh: "sh",
  bash: "sh",
  shell: "sh",
  zsh: "sh",
  powershell: "ps1",
  ps1: "ps1",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  xml: "xml",
  dockerfile: "dockerfile",
  lua: "lua",
  csharp: "cs",
  cs: "cs",
  diff: "diff",
};

/** A name a fenced block's language can be told by: `rust` as `code.rs`. */
export function nameFor(lang: string): string {
  const ending = EXTENSIONS[lang.toLowerCase()];
  if (ending === "dockerfile") return "Dockerfile";
  return ending ? `code.${ending}` : "code.txt";
}

function useScheme(): "light" | "dark" {
  return useTheme().scheme === "light" ? "light" : "dark";
}

function Plain({ text }: { text: string }) {
  return <pre className="ca-plain">{text}</pre>;
}

/** Lines of code with their language coloured. `name` is a file name or path. */
export const Code = memo(function Code({
  name,
  text,
  numbers = false,
}: {
  name: string;
  text: string;
  numbers?: boolean;
}) {
  const themeType = useScheme();
  const file = useMemo(() => ({ name, contents: text }), [name, text]);
  const options = useMemo(
    () => ({
      theme: THEME,
      themeType,
      disableFileHeader: true,
      disableLineNumbers: !numbers,
      overflow: "scroll" as const,
      unsafeCSS: INNER_CSS,
    }),
    [themeType, numbers],
  );
  return (
    <Guard fallback={<Plain text={text} />}>
      <File file={file} options={options} style={FRAME} disableWorkerPool />
    </Guard>
  );
});

/** A change to a file, from what it held and what it holds now. */
export const Change = memo(function Change({
  path,
  oldText,
  newText,
  layout,
}: {
  path: string;
  oldText: string | null;
  newText: string;
  layout: "unified" | "split";
}) {
  const themeType = useScheme();
  const oldFile = useMemo(() => ({ name: path, contents: oldText ?? "" }), [path, oldText]);
  const newFile = useMemo(() => ({ name: path, contents: newText }), [path, newText]);
  const options = useMemo(
    () => ({
      theme: THEME,
      themeType,
      diffStyle: layout,
      disableFileHeader: true,
      overflow: "scroll" as const,
      hunkSeparators: "simple" as const,
      lineDiffType: "word" as const,
      unsafeCSS: INNER_CSS,
    }),
    [themeType, layout],
  );
  return (
    <Guard fallback={<Plain text={newText} />}>
      <MultiFileDiff oldFile={oldFile} newFile={newFile} options={options} style={FRAME} disableWorkerPool />
    </Guard>
  );
});

/** A change written as a patch, as agents put them in their answers. */
export const Patch = memo(function Patch({ text, layout }: { text: string; layout: "unified" | "split" }) {
  const themeType = useScheme();
  const options = useMemo(
    () => ({
      theme: THEME,
      themeType,
      diffStyle: layout,
      overflow: "scroll" as const,
      hunkSeparators: "simple" as const,
      unsafeCSS: INNER_CSS,
    }),
    [themeType, layout],
  );
  return (
    <Guard fallback={<Plain text={text} />}>
      <PatchDiff patch={text} options={options} style={FRAME} disableWorkerPool />
    </Guard>
  );
});

/** Whether text is a patch the library can read: it names its files and has a hunk. */
export function isPatch(text: string): boolean {
  return /^(--- |diff --git )/m.test(text) && /^@@ /m.test(text);
}

/** How many lines a change takes away and adds, by the lines the two texts do not share. */
export function countChange(oldText: string | null, newText: string): { added: number; removed: number } {
  const before = oldText === null || oldText === "" ? [] : oldText.replace(/\n$/, "").split("\n");
  const after = newText === "" ? [] : newText.replace(/\n$/, "").split("\n");
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  const left = new Map<string, number>();
  for (const line of before.slice(start, before.length - end)) left.set(line, (left.get(line) ?? 0) + 1);
  let shared = 0;
  const middle = after.slice(start, after.length - end);
  for (const line of middle) {
    const have = left.get(line) ?? 0;
    if (have > 0) {
      left.set(line, have - 1);
      shared += 1;
    }
  }
  return { added: middle.length - shared, removed: before.length - start - end - shared };
}

/** A change as a patch, for the clipboard. */
export function asPatch(path: string, oldText: string | null, newText: string): string {
  const before = oldText === null || oldText === "" ? [] : oldText.replace(/\n$/, "").split("\n");
  const after = newText === "" ? [] : newText.replace(/\n$/, "").split("\n");
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let end = 0;
  while (
    end < before.length - start &&
    end < after.length - start &&
    before[before.length - 1 - end] === after[after.length - 1 - end]
  ) {
    end += 1;
  }
  const lead = Math.max(0, start - 3);
  const tailOld = Math.min(before.length, before.length - end + 3);
  const tailNew = Math.min(after.length, after.length - end + 3);
  const lines = [
    ...before.slice(lead, start).map((line) => ` ${line}`),
    ...before.slice(start, before.length - end).map((line) => `-${line}`),
    ...after.slice(start, after.length - end).map((line) => `+${line}`),
    ...before.slice(before.length - end, tailOld).map((line) => ` ${line}`),
  ];
  const from = oldText === null ? "/dev/null" : `a/${path}`;
  return `--- ${from}\n+++ b/${path}\n@@ -${before.length === 0 ? 0 : lead + 1},${tailOld - lead} +${after.length === 0 ? 0 : lead + 1},${tailNew - lead} @@\n${lines.join("\n")}\n`;
}
