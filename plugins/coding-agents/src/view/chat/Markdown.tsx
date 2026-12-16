/**
 * An agent's words, drawn from their Markdown: headings, lists, tables and quotes in
 * the look of Prose UI, and fenced blocks by what they hold: code with its language
 * coloured, a patch as a diff, a Mermaid diagram as its drawing, a notebook as its
 * cells.
 *
 * While an answer is still being written its last block may be unfinished; what is not
 * closed yet is closed for the drawing, so nothing flickers between a half-written
 * mark and its text.
 */

import { memo, type ReactNode, useMemo, useRef } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remend from "remend";

import { Icon } from "../common.tsx";
import { keepSource } from "./asMarkdown.ts";
import { Code, isPatch, nameFor, Patch } from "./code.tsx";
import { Mermaid } from "./Mermaid.tsx";
import { Notebook, parseNotebook } from "./Notebook.tsx";
import { rehypeWords } from "./words.ts";

export interface MarkdownTools {
  readonly layout: "unified" | "split";
  copy(text: string, what: string): void;
  open(path: string): void;
  copied: string | null;
}

/** Whether an address is one a view may offer to open: the web, or a file. */
function linkOf(href: string | undefined): { kind: "web" | "file"; target: string } | null {
  if (!href) return null;
  if (/^https?:\/\//i.test(href)) return { kind: "web", target: href };
  if (/^file:\/\//i.test(href)) {
    try {
      return { kind: "file", target: decodeURIComponent(href.replace(/^file:\/\/\/?/i, "").replace(/^([A-Za-z]:)/, "$1")) };
    } catch {
      return null;
    }
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith("#")) return null;
  return { kind: "file", target: href.split("#")[0] ?? href };
}

function Fence({ lang, text, closed, tools, id }: { lang: string; text: string; closed: boolean; tools: MarkdownTools; id: string }) {
  const kind = lang.toLowerCase();
  // A diagram or a notebook is drawn once it is all there; until then it is its text.
  if (kind === "mermaid" && closed) {
    return (
      <div className="ca-fence" ref={keepSource(lang, text)}>
        <Mermaid source={text} />
      </div>
    );
  }
  if ((kind === "ipynb" || kind === "notebook") && closed) {
    const notebook = parseNotebook(text);
    if (notebook) {
      return (
        <div className="ca-fence" ref={keepSource(lang, text)}>
          <Notebook notebook={notebook} markdown={(source) => <Markdown text={source} tools={tools} />} />
        </div>
      );
    }
  }
  const patch = (kind === "diff" || kind === "patch") && closed && isPatch(text);
  return (
    <div className="ca-code not-prose" ref={keepSource(lang, text)}>
      <div className="ca-code-head">
        <span>{patch ? "Changes" : lang || "text"}</span>
        <span className="ca-grow" />
        <button
          type="button"
          className={tools.copied === id ? "ca-act copied" : "ca-act"}
          onClick={() => tools.copy(text, id)}
          aria-label={patch ? "Copy as patch" : "Copy code"}
        >
          <Icon name={tools.copied === id ? "check" : "copy"} />
          Copy
        </button>
      </div>
      {patch ? <Patch text={text} layout={tools.layout} /> : <Code name={nameFor(kind)} text={text} />}
    </div>
  );
}

/** What the drawing of one Markdown text reads when it draws: kept current on every draw. */
interface Now {
  tools: MarkdownTools;
  source: string;
  streaming: boolean;
}

/**
 * The elements a text is drawn with. They are made once for each text and read what
 * they need from `now`: a new set would be new kinds of element to React, which would
 * throw away every code block, table and diagram and build them again (colouring the
 * code anew), so they would flicker on every change to the text or its tools.
 */
function componentsFor(now: { readonly current: Now }): Components {
  return {
    // A fenced block comes as `pre > code`; the block is drawn by `code` below.
    pre: ({ children }) => <>{children}</>,
    code: ({ className, children, node }) => {
      const { tools, source, streaming } = now.current;
      const text = String(children ?? "");
      const lang = /language-([^\s]+)/.exec(className ?? "")?.[1] ?? "";
      const start = node?.position?.start;
      const end = node?.position?.end;
      const block = start !== undefined && end !== undefined && (start.line !== end.line || lang !== "" || text.includes("\n"));
      if (!block) return <code>{children}</code>;
      // The block is still being written while it is the last thing in the text.
      const closed = !streaming || (end?.offset ?? 0) < source.trimEnd().length - 3;
      return (
        <Fence
          lang={lang}
          text={text.replace(/\n$/, "")}
          closed={closed}
          tools={tools}
          id={`code:${start.offset ?? start.line}`}
        />
      );
    },
    a: ({ href, children }) => {
      const { tools } = now.current;
      const link = linkOf(href);
      if (!link) return <span>{children}</span>;
      return (
        <button type="button" className="ca-link" title={link.target} onClick={() => tools.open(link.target)}>
          {children}
        </button>
      );
    },
    // A view loads nothing from elsewhere, so a picture is shown as where it is.
    img: ({ alt, src }) => <span className="ca-muted">[{alt || "image"}{typeof src === "string" && src !== "" ? `: ${src}` : ""}]</span>,
    table: ({ children }) => (
      <div className="ca-table">
        <table>{children}</table>
      </div>
    ),
  };
}

/** While an answer is written its words come in one by one; once it is done they are text. */
const STREAMING = [rehypeWords];
const STILL: typeof STREAMING = [];
const REMARK = [remarkGfm];

export const Markdown = memo(function Markdown({
  text,
  tools,
  streaming = false,
}: {
  text: string;
  tools: MarkdownTools;
  streaming?: boolean;
}): ReactNode {
  const source = useMemo(() => (streaming ? remend(text) : text), [text, streaming]);
  const now = useRef<Now>({ tools, source, streaming });
  now.current = { tools, source, streaming };
  const components = useMemo(() => componentsFor(now), []);
  return (
    <ReactMarkdown remarkPlugins={REMARK} rehypePlugins={streaming ? STREAMING : STILL} components={components} skipHtml>
      {source}
    </ReactMarkdown>
  );
});

/** Markdown as the text it stands for, for copying without its marks. */
export function plainText(markdown: string): string {
  return markdown
    .replace(/```[^\n]*\n?/g, "")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1$2")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
}
