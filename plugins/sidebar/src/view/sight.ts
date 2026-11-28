/**
 * Which rows of a long list are in sight. Each row is given its height, so the place of
 * every row is known without drawing it, and only those in sight (and a few around them)
 * are drawn.
 */

export interface Placed {
  /** Where each row begins, from the list's top. */
  readonly tops: readonly number[];
  /** The whole list's height. */
  readonly total: number;
}

export function place(heights: readonly number[]): Placed {
  const tops: number[] = [];
  let at = 0;
  for (const height of heights) {
    tops.push(at);
    at += height;
  }
  return { tops, total: at };
}

/** The rows `from` up to (not with) `to` are drawn. */
export interface Range {
  readonly from: number;
  readonly to: number;
}

/**
 * The rows that show in a view `height` tall scrolled `scrolled` down, with `extra` more
 * on each side so that a quick scroll finds them drawn.
 */
export function inSight(placed: Placed, heights: readonly number[], scrolled: number, height: number, extra = 6): Range {
  const count = heights.length;
  if (count === 0) return { from: 0, to: 0 };
  // The first row whose bottom is below the top of the view.
  let low = 0;
  let high = count - 1;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((placed.tops[mid] ?? 0) + (heights[mid] ?? 0) <= scrolled) low = mid + 1;
    else high = mid;
  }
  const first = low;
  let last = first;
  const bottom = scrolled + Math.max(height, 0);
  while (last < count && (placed.tops[last] ?? 0) < bottom) last += 1;
  return { from: Math.max(0, first - extra), to: Math.min(count, last + extra) };
}
