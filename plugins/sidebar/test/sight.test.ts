import { describe, expect, it } from "vitest";

import { inSight, place } from "../src/view/sight.ts";

describe("the rows in sight", () => {
  const heights = [34, 40, 38, 34, 34, 34, 34, 34, 34, 34];
  const placed = place(heights);

  it("places each row below the one before", () => {
    expect(placed.tops.slice(0, 4)).toEqual([0, 34, 74, 112]);
    expect(placed.total).toBe(350);
  });

  it("draws those in sight and a few around them", () => {
    expect(inSight(placed, heights, 0, 100, 0)).toEqual({ from: 0, to: 3 });
    expect(inSight(placed, heights, 120, 60, 0)).toEqual({ from: 3, to: 5 });
    expect(inSight(placed, heights, 120, 60, 2)).toEqual({ from: 1, to: 7 });
    expect(inSight(placed, heights, 340, 400, 0)).toEqual({ from: 9, to: 10 });
  });

  it("draws nothing of an empty list", () => {
    expect(inSight(place([]), [], 0, 500)).toEqual({ from: 0, to: 0 });
  });

  it("finds its place in a long list quickly", () => {
    const many = Array.from({ length: 5000 }, () => 34);
    const range = inSight(place(many), many, 34 * 2500, 340, 0);
    expect(range).toEqual({ from: 2500, to: 2510 });
  });
});
