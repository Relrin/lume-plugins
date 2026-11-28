/**
 * A list that draws only the rows in sight. Each row is given its height, and is drawn in
 * a slot of exactly that height at its place, so that hundreds of sessions cost no more to
 * draw than the few that show.
 */

import { type CSSProperties, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";

import { inSight, place } from "./sight.ts";

interface Props<T> {
  readonly rows: readonly T[];
  readonly keyOf: (row: T) => string;
  readonly heightOf: (row: T) => number;
  /** The space above a row inside its slot, where the row stands apart from the one before. */
  readonly gapOf?: (row: T) => number;
  readonly render: (row: T) => ReactNode;
  readonly className?: string;
  readonly style?: CSSProperties;
  readonly label: string;
}

export function Window<T>({ rows, keyOf, heightOf, gapOf, render, className, style, label }: Props<T>) {
  const box = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ scrolled: 0, height: 800 });
  const heights = useMemo(() => rows.map(heightOf), [rows, heightOf]);
  const placed = useMemo(() => place(heights), [heights]);

  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const measure = () => setView({ scrolled: element.scrollTop, height: element.clientHeight });
    measure();
    const watcher = new ResizeObserver(measure);
    watcher.observe(element);
    element.addEventListener("scroll", measure, { passive: true });
    return () => {
      watcher.disconnect();
      element.removeEventListener("scroll", measure);
    };
  }, []);

  const range = inSight(placed, heights, view.scrolled, view.height);
  const drawn: ReactNode[] = [];
  for (let at = range.from; at < range.to; at += 1) {
    const row = rows[at] as T;
    const gap = gapOf?.(row) ?? 0;
    drawn.push(
      <div
        key={keyOf(row)}
        className="sb-slot"
        role="listitem"
        style={{ top: placed.tops[at], height: heights[at], paddingTop: gap }}
      >
        {render(row)}
      </div>,
    );
  }
  return (
    <div ref={box} className={className} style={style}>
      <div className="sb-window" role="list" aria-label={label} style={{ height: placed.total }}>
        {drawn}
      </div>
    </div>
  );
}
