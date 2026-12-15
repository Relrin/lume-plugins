/**
 * A colour of the user's own, picked on a square of saturation and brightness and a bar of
 * hues, or typed as `#rgb` or `#rrggbb`, as the window's own colour picker does for tabs.
 * Nothing is kept until Apply is pressed, or Enter in the field; Cancel or Escape goes back
 * with everything as it was.
 */

import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";

import { type Hsv, hexToHsv, hsvToHex, looksWrong, parseHex } from "./colour.ts";

/** How far an arrow key moves the square's knob, and with Shift held. */
const SQUARE_STEP = 0.02;
const SQUARE_STEP_LARGE = 0.1;

/** How far an arrow key moves the hue, in degrees, and with Shift held. */
const HUE_STEP = 5;
const HUE_STEP_LARGE = 30;

/** The highest hue the bar gives: the right end is the left end again. */
const HUE_MAX = 359.9;

/** The colour on the screen under the pointer, where the webview can pick one. */
interface EyeDropperLike {
  open(): Promise<{ sRGBHex: string }>;
}

function eyeDropper(): (new () => EyeDropperLike) | undefined {
  return (window as unknown as { EyeDropper?: new () => EyeDropperLike }).EyeDropper;
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function ColourPicker({
  start,
  onMix,
  onApply,
  onCancel,
}: {
  /** The colour it starts from, as `#rrggbb`. */
  start: string;
  /** Told the colour as it is mixed, for what shows it beside the picker. */
  onMix: (hex: string) => void;
  onApply: (hex: string) => void;
  onCancel: () => void;
}) {
  const [hsv, setHsv] = useState<Hsv>(() => hexToHsv(start));
  const [typed, setTyped] = useState(start.slice(1));
  const [tried, setTried] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const Dropper = eyeDropper();

  const parsed = parseHex(typed);
  const mixed = hsvToHex(hsv);
  const wrong = looksWrong(typed, tried);

  useEffect(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  useEffect(() => {
    onMix(parsed ?? start);
  }, [parsed, start, onMix]);

  const fromHsv = (next: Hsv) => {
    setHsv(next);
    setTyped(hsvToHex(next).slice(1));
    setTried(false);
  };
  const fromHex = (hex: string) => {
    const next = hexToHsv(hex);
    // A grey has no hue of its own: the bar stays where it was.
    setHsv((held) => (next.s === 0 ? { ...next, h: held.h } : next));
  };

  const apply = () => {
    const hex = parseHex(typed);
    if (hex === null) {
      setTried(true);
      field.current?.focus();
      return;
    }
    onApply(hex);
  };

  /** Follows the pointer over the square or the bar until it is let go. */
  const drag = (event: PointerEvent<HTMLDivElement>, part: "square" | "hue") => {
    if (event.button > 0) return;
    event.preventDefault();
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    const at = (x: number, y: number) => {
      const across = clamp((x - rect.left) / rect.width);
      const down = clamp((y - rect.top) / rect.height);
      setHsv((held) => {
        const next = part === "square" ? { ...held, s: across, v: 1 - down } : { ...held, h: Math.min(HUE_MAX, across * 360) };
        setTyped(hsvToHex(next).slice(1));
        return next;
      });
      setTried(false);
    };
    at(event.clientX, event.clientY);
    element.focus({ preventScroll: true });
    element.setPointerCapture(event.pointerId);
    const move = (moved: globalThis.PointerEvent) => at(moved.clientX, moved.clientY);
    const up = () => {
      element.removeEventListener("pointermove", move);
      element.removeEventListener("pointerup", up);
      element.removeEventListener("pointercancel", up);
    };
    element.addEventListener("pointermove", move);
    element.addEventListener("pointerup", up);
    element.addEventListener("pointercancel", up);
  };

  const squareKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Readonly<Record<string, readonly [number, number]>> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, 1],
      ArrowDown: [0, -1],
    };
    const move = moves[event.key];
    if (!move) return;
    event.preventDefault();
    const step = event.shiftKey ? SQUARE_STEP_LARGE : SQUARE_STEP;
    fromHsv({ ...hsv, s: clamp(hsv.s + move[0] * step), v: clamp(hsv.v + move[1] * step) });
  };

  const hueKey = (event: KeyboardEvent<HTMLDivElement>) => {
    const moves: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    const step = event.shiftKey ? HUE_STEP_LARGE : HUE_STEP;
    fromHsv({ ...hsv, h: (hsv.h + move * step + 360) % 360 });
  };

  const pick = () => {
    if (!Dropper) return;
    new Dropper().open().then(
      (result) => {
        const hex = parseHex(result.sRGBHex);
        if (hex === null) return;
        setTyped(hex.slice(1));
        setTried(false);
        fromHex(hex);
      },
      // Pressing Escape over the screen gives no colour, and that is all.
      () => undefined,
    );
  };

  // The hue at its fullest, which the square shades and the bar's knob shows.
  const hue = hsvToHex({ h: hsv.h, s: 1, v: 1 });
  return (
    <div
      className="sb-picker"
      role="group"
      aria-label="Custom colour"
      onKeyDown={(event) => {
        // Escape goes back to the swatches; the menu stays open.
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <div
        className="sb-picker-square"
        style={{ backgroundColor: hue }}
        role="slider"
        tabIndex={0}
        aria-label="Saturation and brightness"
        aria-valuetext={`Saturation ${Math.round(hsv.s * 100)}%, brightness ${Math.round(hsv.v * 100)}%`}
        onPointerDown={(event) => drag(event, "square")}
        onKeyDown={squareKey}
      >
        <span
          className="sb-picker-knob"
          style={{ left: `${(hsv.s * 100).toFixed(2)}%`, top: `${((1 - hsv.v) * 100).toFixed(2)}%`, background: mixed }}
        />
      </div>
      <div
        className="sb-picker-hue"
        role="slider"
        tabIndex={0}
        aria-label="Hue"
        aria-valuemin={0}
        aria-valuemax={360}
        aria-valuenow={Math.round(hsv.h)}
        onPointerDown={(event) => drag(event, "hue")}
        onKeyDown={hueKey}
      >
        <span className="sb-picker-knob" style={{ left: `${((hsv.h / 360) * 100).toFixed(2)}%`, background: hue }} />
      </div>
      <div className="sb-picker-row">
        <span className="sb-picker-compare" title="Before · after">
          <i style={{ background: start }} />
          <i style={{ background: parsed ?? start }} />
        </span>
        <label className="sb-picker-hex" data-wrong={wrong || undefined}>
          <span aria-hidden="true">#</span>
          <input
            ref={field}
            type="text"
            value={typed}
            aria-label="Hex colour, #rgb or #rrggbb"
            aria-invalid={parsed === null}
            spellCheck={false}
            autoComplete="off"
            maxLength={7}
            onChange={(event) => {
              const text = event.target.value.replace(/^#/, "").slice(0, 6);
              setTyped(text);
              setTried(false);
              const hex = parseHex(text);
              if (hex !== null) fromHex(hex);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                apply();
              }
            }}
          />
        </label>
        {Dropper && (
          <button
            type="button"
            className="sb-picker-icon"
            title="Pick a colour from the screen"
            aria-label="Pick a colour from the screen"
            onClick={pick}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m2 22 1-1h3l9-9" />
              <path d="M3 21v-3l9-9" />
              <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
            </svg>
          </button>
        )}
      </div>
      {wrong && (
        <div className="sb-picker-error" role="alert">
          Use #rgb or #rrggbb, like #7af or #77aaff
        </div>
      )}
      <div className="sb-picker-foot">
        <button type="button" className="sb-picker-button" data-quiet="" onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="sb-picker-button" onClick={apply}>
          Apply
        </button>
      </div>
    </div>
  );
}
