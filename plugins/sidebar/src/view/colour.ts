/**
 * The maths of the custom colour picker: a colour written as `#rrggbb`, and the same colour
 * as hue, saturation and brightness for the square and the bar it is picked on. Nothing
 * here touches the page.
 */

/** A colour as hue (0 to 360), saturation and brightness (each 0 to 1). */
export interface Hsv {
  readonly h: number;
  readonly s: number;
  readonly v: number;
}

/**
 * A colour typed as `#rgb` or `#rrggbb`, in either case and with or without its `#`,
 * written as `#rrggbb` in small letters. `null` when it is no such colour.
 */
export function parseHex(typed: string): string | null {
  const found = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(typed.trim());
  if (!found?.[1]) return null;
  const digits = found[1].toLowerCase();
  const long = digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits;
  return `#${long}`;
}

/** A colour the page computed, as `rgb(r, g, b)` or `rgba(...)`, written as `#rrggbb`. */
export function rgbToHex(computed: string): string | null {
  const found = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/i.exec(computed.trim());
  if (found === null) return parseHex(computed);
  const hex = found
    .slice(1, 4)
    .map((part) => Math.min(255, Number(part)).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
}

/** A colour written as `#rrggbb` as hue, saturation and brightness. */
export function hexToHsv(hex: string): Hsv {
  const value = Number.parseInt(hex.slice(1), 16);
  const red = ((value >> 16) & 255) / 255;
  const green = ((value >> 8) & 255) / 255;
  const blue = (value & 255) / 255;
  const most = Math.max(red, green, blue);
  const least = Math.min(red, green, blue);
  const spread = most - least;
  let hue = 0;
  if (spread !== 0) {
    if (most === red) hue = ((green - blue) / spread) % 6;
    else if (most === green) hue = (blue - red) / spread + 2;
    else hue = (red - green) / spread + 4;
  }
  return { h: (hue * 60 + 360) % 360, s: most === 0 ? 0 : spread / most, v: most };
}

/** Hue, saturation and brightness as a colour written as `#rrggbb`. */
export function hsvToHex({ h, s, v }: Hsv): string {
  const channel = (offset: number) => {
    const at = (offset + h / 60) % 6;
    const value = v - v * s * Math.max(0, Math.min(at, 4 - at, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(5)}${channel(3)}${channel(1)}`;
}

/** Whether what is typed in the field should be said to be wrong already. */
export function looksWrong(typed: string, tried: boolean): boolean {
  if (parseHex(typed) !== null) return false;
  return tried || /[^0-9a-f#]/i.test(typed) || typed.replace(/^#/, "").length > 6;
}
