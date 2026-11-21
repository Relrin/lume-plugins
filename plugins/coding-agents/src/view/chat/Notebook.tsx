/**
 * A Jupyter notebook, shown for reading: its text cells as text, its code cells with
 * their language coloured, and what each cell printed or drew when it was last run, as
 * the notebook's file keeps it. Nothing is run here, and nothing is fetched.
 */

import DOMPurify from "dompurify";
import { memo, type ReactNode, useMemo } from "react";

import { Code, nameFor } from "./code.tsx";

type Text = string | string[] | undefined;

interface Output {
  output_type?: string;
  name?: string;
  text?: Text;
  data?: Record<string, Text | Record<string, unknown>>;
  ename?: string;
  evalue?: string;
  traceback?: string[];
}

interface Cell {
  cell_type?: string;
  source?: Text;
  execution_count?: number | null;
  outputs?: Output[];
}

export interface NotebookFile {
  cells: Cell[];
  language: string;
}

function joined(text: Text | Record<string, unknown>): string {
  if (Array.isArray(text)) return text.join("");
  return typeof text === "string" ? text : "";
}

/** A notebook read from its file's text, or null where the text is not a notebook. */
export function parseNotebook(text: string): NotebookFile | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  const notebook = parsed as { cells?: unknown; metadata?: { language_info?: { name?: unknown }; kernelspec?: { language?: unknown } } };
  if (typeof notebook !== "object" || notebook === null || !Array.isArray(notebook.cells)) return null;
  const named = notebook.metadata?.language_info?.name ?? notebook.metadata?.kernelspec?.language;
  return {
    cells: notebook.cells.filter((cell): cell is Cell => typeof cell === "object" && cell !== null),
    language: typeof named === "string" ? named : "python",
  };
}

/** Text without the terminal's colour codes a kernel puts in what it prints. */
export function stripAnsi(text: string): string {
  // eslint-disable-next-line no-control-regex
  return text.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, "");
}

const IMAGES = ["image/png", "image/jpeg", "image/gif", "image/webp"] as const;

/** What a cell left behind, in the richest form that can be shown without running it. */
function OutputView({ output }: { output: Output }): ReactNode {
  if (output.output_type === "stream") {
    return <pre className={output.name === "stderr" ? "ca-nb-out ca-nb-err" : "ca-nb-out"}>{stripAnsi(joined(output.text))}</pre>;
  }
  if (output.output_type === "error") {
    const trace = Array.isArray(output.traceback) ? output.traceback.join("\n") : `${output.ename ?? "Error"}: ${output.evalue ?? ""}`;
    return <pre className="ca-nb-out ca-nb-err">{stripAnsi(trace)}</pre>;
  }
  const data = output.data ?? {};
  for (const type of IMAGES) {
    const image = joined(data[type]).replace(/\s+/g, "");
    if (image !== "") return <img className="ca-nb-img" alt="What the cell drew" src={`data:${type};base64,${image}`} />;
  }
  const html = joined(data["text/html"]);
  if (html !== "") {
    // A table or other markup the cell made: kept to what is plainly content.
    const clean = DOMPurify.sanitize(html, {
      USE_PROFILES: { html: true },
      FORBID_TAGS: ["style", "form", "input", "button", "iframe", "img", "video", "audio", "a"],
      FORBID_ATTR: ["style", "class", "id"],
    });
    return <div className="ca-nb-html" dangerouslySetInnerHTML={{ __html: clean }} />;
  }
  const plain = joined(data["text/plain"]);
  if (plain !== "") return <pre className="ca-nb-out">{stripAnsi(plain)}</pre>;
  const kinds = Object.keys(data);
  return kinds.length > 0 ? <div className="ca-muted ca-nb-none">Output of a kind that is not shown here: {kinds.join(", ")}</div> : null;
}

export const Notebook = memo(function Notebook({
  notebook,
  markdown,
}: {
  notebook: NotebookFile;
  /** Draws a text cell; given by the Markdown view, which this one is used from. */
  markdown: (text: string) => ReactNode;
}) {
  const name = useMemo(() => nameFor(notebook.language), [notebook.language]);
  return (
    <div className="ca-nb not-prose">
      <div className="ca-code-head">
        <span>Notebook</span>
        <span className="ca-grow" />
        <span className="ca-muted">
          {notebook.cells.length} {notebook.cells.length === 1 ? "cell" : "cells"} · {notebook.language} · not run here
        </span>
      </div>
      {notebook.cells.map((cell, index) => {
        const source = joined(cell.source);
        if (cell.cell_type === "markdown") {
          return (
            <div key={index} className="ca-nb-cell ca-nb-md">
              {markdown(source)}
            </div>
          );
        }
        if (cell.cell_type !== "code") {
          return (
            <div key={index} className="ca-nb-cell">
              <pre className="ca-nb-out">{source}</pre>
            </div>
          );
        }
        return (
          <div key={index} className="ca-nb-cell">
            <div className="ca-nb-in">
              <span className="ca-nb-count" aria-hidden="true">
                [{cell.execution_count ?? " "}]
              </span>
              <div className="ca-nb-src">
                <Code name={name} text={source} />
              </div>
            </div>
            {(cell.outputs ?? []).map((output, at) => (
              <div key={at} className="ca-nb-result">
                <OutputView output={output} />
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
});
