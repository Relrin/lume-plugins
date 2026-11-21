/**
 * A diagram written in Mermaid's notation, drawn in the window's colours. A diagram
 * that cannot be drawn, or a kind the drawer does not know, is shown as its source.
 */

import { renderMermaidSVG } from "beautiful-mermaid";
import DOMPurify from "dompurify";
import { memo, useMemo, useState } from "react";

import { Code } from "./code.tsx";

/** The drawing of a diagram, or null where it cannot be drawn. */
export function drawMermaid(source: string): string | null {
  try {
    const svg = renderMermaidSVG(source, {
      bg: "var(--ca-code-bg)",
      fg: "var(--lume-color-text)",
      line: "var(--lume-color-text-muted)",
      accent: "var(--lume-color-accent)",
      muted: "var(--lume-color-text-muted)",
      surface: "var(--lume-color-card)",
      border: "var(--lume-color-border)",
      font: "inherit",
      transparent: true,
      padding: 24,
    });
    // The drawing asks for fonts from the network, which a view cannot reach and does
    // not need: it is drawn in the window's own font.
    const offline = svg.replace(/@import\s+url\([^)]*\);?/g, "");
    // The labels are the agent's words: whatever in them is not a shape or a style goes.
    return DOMPurify.sanitize(offline, {
      USE_PROFILES: { svg: true, svgFilters: true },
      ADD_TAGS: ["style", "foreignObject"],
      FORBID_TAGS: ["script", "a"],
    });
  } catch {
    return null;
  }
}

export const Mermaid = memo(function Mermaid({ source }: { source: string }) {
  const svg = useMemo(() => drawMermaid(source), [source]);
  const [shown, setShown] = useState<"diagram" | "source">("diagram");
  if (svg === null) {
    return (
      <div className="ca-code not-prose">
        <div className="ca-code-head">
          <span>mermaid</span>
          <span className="ca-grow" />
          <span className="ca-muted">This diagram could not be drawn</span>
        </div>
        <Code name="diagram.txt" text={source} />
      </div>
    );
  }
  return (
    <div className="ca-code not-prose">
      <div className="ca-code-head">
        <span>Diagram</span>
        <span className="ca-grow" />
        <div className="ca-seg" role="group" aria-label="Diagram or its source">
          <button type="button" aria-pressed={shown === "diagram"} onClick={() => setShown("diagram")}>
            Diagram
          </button>
          <button type="button" aria-pressed={shown === "source"} onClick={() => setShown("source")}>
            Source
          </button>
        </div>
      </div>
      {shown === "diagram" ? (
        // The drawing is made here from the diagram's text and cleaned of everything
        // but shapes, labels and their styles.
        <div className="ca-mermaid" role="img" aria-label="Diagram" dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        <Code name="diagram.txt" text={source} />
      )}
    </div>
  );
});
