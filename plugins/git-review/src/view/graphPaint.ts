/**
 * Drawing the history's graph. One canvas holds the stretch of it that is on show and
 * a little above and below, and is drawn again only when the list has scrolled past
 * that or the commits changed. A drawing looks at the rows it covers and the lines
 * that cross them, never at the whole history, and strokes all the lines of one colour
 * in one go.
 */

import { type Graph, NODE, OPEN } from "./graph.ts";

/** The sizes the graph is drawn with, in CSS pixels. */
export const ROW = 30;
export const LANE = 14;
export const PAD = 8;
const LINE = 2;
const CORNER = 7;
const DOT = 4.5;
const DOT_MERGE = 3;
const DOT_HEAD = 5;
/** How far a row's band stays from the row's edges, and how strong its colour is. */
const BAND_INSET = 3;
const BAND_ALPHA = 0.12;
/** How far from the edge the band of a commit starts whose lane is out of sight. */
const HIDDEN = 4;

/** The window's colours the lanes take in turn, by their tokens' names. */
export const LANE_TOKENS = [
  "--lume-color-tab-blue",
  "--lume-color-tab-teal",
  "--lume-color-tab-green",
  "--lume-color-tab-yellow",
  "--lume-color-tab-orange",
  "--lume-color-tab-red",
  "--lume-color-tab-pink",
  "--lume-color-tab-purple",
] as const;

export interface Palette {
  /** A colour for each lane, taken in turn. */
  readonly lanes: readonly string[];
  /** What the graph is drawn on, which rings each node. */
  readonly ground: string;
}

/** Where rows are: all the same height, but for a gap below the commit that is open. */
export interface Rows {
  /** The row whose files are listed below it; -1 when none is. */
  readonly open: number;
  /** How tall that list is. */
  readonly gap: number;
}

/** The top of a row. */
export function topOf(rows: Rows, row: number): number {
  return row * ROW + (rows.open !== -1 && row > rows.open ? rows.gap : 0);
}

/** The row at a height: the one whose top is the last at or above it. */
export function rowAt(rows: Rows, y: number): number {
  if (rows.open === -1 || y < (rows.open + 1) * ROW) return Math.floor(y / ROW);
  return Math.max(rows.open, Math.floor((y - rows.gap) / ROW));
}

/** The middle of a lane. */
export function laneX(lane: number): number {
  return PAD + lane * LANE + LANE / 2;
}

/** How wide a graph of `lanes` lanes is drawn. */
export function widthOf(lanes: number): number {
  return PAD + Math.max(1, lanes) * LANE + PAD;
}

export interface Tile {
  /** Where the canvas starts in the list, and how much of the list it covers. */
  readonly top: number;
  readonly height: number;
  readonly width: number;
  /** Device pixels to one CSS pixel. */
  readonly scale: number;
}

/**
 * Draws the part of the graph the tile covers. `head` is the row of the commit that
 * is checked out, or -1.
 */
export function paint(
  context: CanvasRenderingContext2D,
  graph: Graph,
  rows: Rows,
  tile: Tile,
  palette: Palette,
  head: number,
): void {
  const { top, height, width, scale } = tile;
  context.setTransform(scale, 0, 0, scale, 0, 0);
  context.clearRect(0, 0, width, height);
  if (graph.rows === 0) return;
  context.translate(0, -top);

  const first = Math.max(0, rowAt(rows, top) - 1);
  const last = Math.min(graph.rows - 1, rowAt(rows, top + height) + 1);
  if (last < first) return;
  const colours = palette.lanes.length;
  const middle = (row: number) => topOf(rows, row) + ROW / 2;
  const bottom = top + height + ROW;

  // A band from each commit to the edge, in its lane's colour.
  context.globalAlpha = BAND_ALPHA;
  for (let row = first; row <= last; row++) {
    const lane = graph.laneOf(row);
    // A commit in a lane that is out of sight has its band at the edge.
    const x = Math.min(laneX(lane), width - HIDDEN);
    context.fillStyle = palette.lanes[lane % colours] ?? "";
    const y = topOf(rows, row) + BAND_INSET;
    const tall = ROW - 2 * BAND_INSET;
    context.beginPath();
    context.roundRect(x - tall / 2, y, width - x + tall, tall, tall / 2);
    context.fill();
  }
  context.globalAlpha = 1;

  // The lines, gathered by colour.
  const paths: (Path2D | undefined)[] = [];
  graph.edgesIn(first, last, (childRow, parentRow, childLane, viaLane, parentLane) => {
    const colour = viaLane % colours;
    let path = paths[colour];
    if (!path) {
      path = new Path2D();
      paths[colour] = path;
    }
    const x = laneX(childLane);
    const y = middle(childRow);
    const via = laneX(viaLane);
    path.moveTo(x, y);
    if (via !== x) path.arcTo(via, y, via, y + CORNER, CORNER);
    if (parentRow === OPEN) {
      // Its parent is further down than was read.
      path.lineTo(via, bottom);
      return;
    }
    const end = middle(parentRow);
    const to = laneX(parentLane);
    if (to === via) {
      path.lineTo(via, end);
    } else {
      path.lineTo(via, end - CORNER);
      path.arcTo(via, end, to, end, CORNER);
      path.lineTo(to, end);
    }
  });
  context.lineWidth = LINE;
  context.lineCap = "round";
  context.lineJoin = "round";
  for (let colour = 0; colour < paths.length; colour++) {
    const path = paths[colour];
    if (!path) continue;
    context.strokeStyle = palette.lanes[colour] ?? "";
    context.stroke(path);
  }

  // The commits themselves, over the lines.
  context.lineWidth = LINE;
  for (let row = first; row <= last; row++) {
    const lane = graph.laneOf(row);
    const x = laneX(lane);
    const y = middle(row);
    const colour = palette.lanes[lane % colours] ?? "";
    const kind = graph.kindOf(row);
    context.beginPath();
    if (x + DOT > width) {
      // Its lane is out of sight: half a node at the edge says where it went.
      context.arc(width, y, DOT, Math.PI / 2, (Math.PI * 3) / 2);
      context.fillStyle = colour;
      context.fill();
      continue;
    }
    if (row === head) {
      // The commit that is checked out: a ring.
      context.arc(x, y, DOT_HEAD, 0, Math.PI * 2);
      context.fillStyle = palette.ground;
      context.fill();
      context.strokeStyle = colour;
      context.stroke();
      context.beginPath();
      context.arc(x, y, 1.75, 0, Math.PI * 2);
      context.fillStyle = colour;
      context.fill();
      continue;
    }
    context.arc(x, y, kind === NODE.merge ? DOT_MERGE : DOT, 0, Math.PI * 2);
    context.fillStyle = colour;
    context.fill();
    context.strokeStyle = palette.ground;
    context.stroke();
  }
}
