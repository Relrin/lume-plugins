import { describe, expect, it } from "vitest";

import { isColour } from "../src/shared.ts";
import { hexToHsv, hsvToHex, looksWrong, parseHex, rgbToHex } from "../src/view/colour.ts";

describe("a workspace's own colour", () => {
  it("is read as #rgb or #rrggbb, with or without its #, and written small", () => {
    expect(parseHex("#7AF")).toBe("#77aaff");
    expect(parseHex("77aaff")).toBe("#77aaff");
    expect(parseHex(" #12345 ")).toBeNull();
    expect(parseHex("plaid")).toBeNull();
  });

  it("goes to hue, saturation and brightness and back unchanged", () => {
    for (const hex of ["#ff0000", "#00ff00", "#0000ff", "#77aaff", "#808080", "#000000", "#ffffff", "#c792ea"]) {
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
    expect(hexToHsv("#ff0000")).toEqual({ h: 0, s: 1, v: 1 });
  });

  it("is read from the colour the page computed", () => {
    expect(rgbToHex("rgb(122, 167, 255)")).toBe("#7aa7ff");
    expect(rgbToHex("rgba(0, 0, 0, 0.5)")).toBe("#000000");
    expect(rgbToHex("#7af")).toBe("#77aaff");
  });

  it("is said to be wrong once it cannot be one, or once Apply was tried", () => {
    expect(looksWrong("7a", false)).toBe(false);
    expect(looksWrong("7a", true)).toBe(true);
    expect(looksWrong("7g", false)).toBe(true);
  });

  it("is kept only as #rrggbb in small letters, beside the theme's names", () => {
    expect(isColour("#77aaff")).toBe(true);
    expect(isColour("green")).toBe(true);
    expect(isColour("#77AAFF")).toBe(false);
    expect(isColour("#7af")).toBe(false);
    expect(isColour("url(x)")).toBe(false);
  });
});
