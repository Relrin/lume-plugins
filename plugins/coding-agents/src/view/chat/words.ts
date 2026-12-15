/**
 * The words of an answer that is still being written, each an element of its own, so
 * that a word comes in with a short blur as it arrives instead of the text growing a
 * letter at a time.
 *
 * The drawing keeps each element in its place from one draw to the next, so only the
 * words that are new run their entrance. Code is left as it is: it is read as a block,
 * not word by word.
 */

import type { Options } from "react-markdown";

/** The little of a syntax tree's nodes that is looked at here. */
interface Node {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: Node[];
}

/** Elements whose text is not split. */
const WHOLE = new Set(["code", "pre", "svg", "math"]);

function split(node: Node): void {
  const children = node.children;
  if (children === undefined) return;
  const next: Node[] = [];
  for (const child of children) {
    if (child.type === "element" && child.tagName !== undefined && WHOLE.has(child.tagName)) {
      next.push(child);
      continue;
    }
    if (child.type !== "text" || child.value === undefined) {
      split(child);
      next.push(child);
      continue;
    }
    for (const piece of child.value.split(/(\s+)/)) {
      if (piece === "") continue;
      if (/^\s+$/.test(piece)) next.push({ type: "text", value: piece });
      else
        next.push({
          type: "element",
          tagName: "span",
          properties: { className: ["ca-w"] },
          children: [{ type: "text", value: piece }],
        });
    }
  }
  node.children = next;
}

/** The step that wraps an answer's words, for the drawing of Markdown. */
export const rehypeWords: NonNullable<Options["rehypePlugins"]>[number] = () => (tree: Node) => {
  split(tree);
};
