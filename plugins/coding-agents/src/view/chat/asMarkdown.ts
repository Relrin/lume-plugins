/**
 * What is selected in the conversation, written back as Markdown: headings, emphasis,
 * code, links, lists, quotes and tables as the agent would have written them, so that a
 * piece of an answer can be pasted where Markdown is read.
 *
 * Code blocks are drawn by a library inside a shadow root, which a selection does not
 * reach into: a block's source is kept for its element (`keepSource`), and a selection
 * that touches the block takes all of it.
 */

/** The source of what was drawn from it: a fenced block, a diagram, a notebook. */
const sources = new WeakMap<Element, { readonly lang: string; readonly text: string }>();

/** A ref that keeps the source a block was drawn from, for copying it as Markdown. */
export function keepSource(lang: string, text: string): (element: Element | null) => void {
  return (element) => {
    if (element) sources.set(element, { lang, text });
  };
}

/** The source kept for this element or the nearest block around it. */
export function sourceAt(element: Element | null): { readonly lang: string; readonly text: string } | null {
  for (let at = element; at; at = at.parentElement) {
    const found = sources.get(at);
    if (found) return found;
  }
  return null;
}

/** Parts of the view that are its controls, never the conversation's words. */
const CONTROLS = ".ca-acts, .ca-srcs, .ca-sr, .ca-caret, .ca-code-head, .ca-fcv, .ca-chev, .ca-st, .ca-dvh, [aria-hidden='true']";

const BLOCKS = new Set(["P", "DIV", "SECTION", "ARTICLE", "UL", "OL", "LI", "BLOCKQUOTE", "PRE", "TABLE", "H1", "H2", "H3", "H4", "H5", "H6", "HR"]);

function fence(lang: string, text: string): string {
  // A fence longer than any run of backticks inside it.
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map((run) => run[0].length));
  const marks = "`".repeat(longest + 1);
  return `\n\n${marks}${lang}\n${text.replace(/\n$/, "")}\n${marks}\n\n`;
}

/** Puts `prefix` before the first line and `rest` before the others. */
function indent(text: string, prefix: string, rest: string): string {
  return text
    .split("\n")
    .map((line, index) => (index === 0 ? prefix : line === "" ? rest.trimEnd() : rest) + line)
    .join("\n");
}

function tidy(text: string): string {
  return text
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Writes what of `node` lies in `range` (all of it without one) as Markdown. */
function write(node: Node, range: Range | null): string {
  if (range && !range.intersectsNode(node)) return "";
  if (node.nodeType === Node.TEXT_NODE) {
    let text = node.nodeValue ?? "";
    if (range) {
      const end = node === range.endContainer ? range.endOffset : text.length;
      const start = node === range.startContainer ? range.startOffset : 0;
      text = text.slice(start, end);
    }
    // The line breaks between a list's items or a table's rows are not words.
    return /^\s*\n\s*$/.test(text) ? "" : text;
  }
  if (node.nodeType !== Node.ELEMENT_NODE && node.nodeType !== Node.DOCUMENT_FRAGMENT_NODE) return "";
  const element = node as Element;
  if (node.nodeType === Node.ELEMENT_NODE) {
    const kept = sources.get(element);
    if (kept) return fence(kept.lang, kept.text);
    if (element.matches(CONTROLS) || element.namespaceURI === "http://www.w3.org/2000/svg") return "";
    if (element.matches(".ca-link")) {
      const words = inner(element, range);
      const target = element.getAttribute("title") ?? "";
      return target === "" || target === words ? words : `[${words}](${target})`;
    }
  }
  const tag = node.nodeType === Node.ELEMENT_NODE ? element.tagName : "";
  switch (tag) {
    case "BR":
      return "  \n";
    case "HR":
      return "\n\n---\n\n";
    case "STRONG":
    case "B":
      return wrapped(inner(element, range), "**");
    case "EM":
    case "I":
      return wrapped(inner(element, range), "*");
    case "DEL":
    case "S":
      return wrapped(inner(element, range), "~~");
    case "CODE": {
      const text = inner(element, range);
      const ticks = text.includes("`") ? "``" : "`";
      return text === "" ? "" : `${ticks}${text}${ticks}`;
    }
    case "PRE":
      return fence("", (range ? plainOf(element, range) : element.textContent) ?? "");
    case "H1":
    case "H2":
    case "H3":
    case "H4":
    case "H5":
    case "H6":
      return `\n\n${"#".repeat(Number(tag[1]))} ${inner(element, range).trim()}\n\n`;
    case "BLOCKQUOTE":
      return `\n\n${indent(tidy(inner(element, range)), "> ", "> ")}\n\n`;
    case "UL":
    case "OL": {
      const ordered = tag === "OL";
      let number = Number(element.getAttribute("start") ?? "1");
      const items: string[] = [];
      for (const child of element.children) {
        if (child.tagName !== "LI" || (range && !range.intersectsNode(child))) continue;
        const marker = ordered ? `${number}. ` : "- ";
        number += 1;
        const box = child.querySelector(":scope > input[type=checkbox]") as HTMLInputElement | null;
        const task = box ? (box.checked ? "[x] " : "[ ] ") : "";
        items.push(indent(tidy(inner(child, range)), marker + task, " ".repeat(marker.length)));
      }
      return `\n\n${items.join("\n")}\n\n`;
    }
    case "TABLE":
      return table(element, range);
    case "INPUT":
      return "";
  }
  const text = inner(element, range);
  return BLOCKS.has(tag) ? `\n\n${text}\n\n` : text;
}

function inner(element: Node, range: Range | null): string {
  let text = "";
  for (const child of element.childNodes) text += write(child, range);
  return text;
}

/** Emphasis marks round words, outside the spaces at their ends. */
function wrapped(text: string, marks: string): string {
  const words = text.trim();
  if (words === "") return text;
  const before = text.slice(0, text.indexOf(words[0] as string));
  const after = text.slice(before.length + words.length);
  return `${before}${marks}${words}${marks}${after}`;
}

/** The text of what of `element` lies in `range`. */
function plainOf(element: Element, range: Range): string {
  const part = range.cloneRange();
  const whole = document.createRange();
  whole.selectNodeContents(element);
  if (part.compareBoundaryPoints(Range.START_TO_START, whole) < 0) part.setStart(whole.startContainer, whole.startOffset);
  if (part.compareBoundaryPoints(Range.END_TO_END, whole) > 0) part.setEnd(whole.endContainer, whole.endOffset);
  return part.toString();
}

function table(element: Element, range: Range | null): string {
  const rows: string[][] = [];
  for (const row of element.querySelectorAll("tr")) {
    if (range && !range.intersectsNode(row)) continue;
    rows.push([...row.children].map((cell) => tidy(inner(cell, range)).replace(/\n+/g, " ").replace(/\|/g, "\\|")));
  }
  if (rows.length === 0) return "";
  const width = Math.max(...rows.map((row) => row.length));
  const line = (cells: readonly string[]) => `| ${Array.from({ length: width }, (_, index) => cells[index] ?? "").join(" | ")} |`;
  const lines = rows.map(line);
  // A table needs a header row; one picked from its middle has its first row as that.
  lines.splice(1, 0, line(Array.from({ length: width }, () => "---")));
  return `\n\n${lines.join("\n")}\n\n`;
}

/**
 * The part of `root` that `range` covers, as Markdown; all of `root` without a range.
 * Each of the conversation's blocks (`.ca-blk`) is its own paragraph.
 */
export function asMarkdown(root: Element, range: Range | null): string {
  return tidy(write(root, range));
}
