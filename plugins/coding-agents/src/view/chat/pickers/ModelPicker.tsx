/**
 * Choosing the model and how hard it thinks, in one place: a list of the models the
 * agent offers, searched by typing where there are many, and the effort under it. The
 * keyboard stays in the search field and moves a mark through the list.
 */

import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import type { AgentOption, Mode, Model } from "../../../shared.ts";
import { cx, Icon } from "../../common.tsx";
import { Options } from "./Menu.tsx";
import { depthOf, marked, moved, providerOf, type Row, rowsOf, SEARCH_FROM, sharedPrefix } from "./models.ts";

/** How much of the list's end fades while there is more below it. */
const FADE_PX = 24;

export function ModelPicker({
  models,
  model,
  recent,
  efforts,
  effort,
  options,
  onModel,
  onEffort,
  onSetOption,
}: {
  models: readonly Model[];
  model: string | undefined;
  recent: readonly string[];
  efforts: readonly Mode[];
  effort: string | undefined;
  /** The agent's options that go with the model. */
  options: readonly AgentOption[];
  onModel(id: string): void;
  onEffort(id: string): void;
  onSetOption(id: string, value: string | boolean): void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () => new Set(model === undefined ? [] : [providerOf(model, depthOf(models))]),
  );
  // What every name begins with is said once, by the search field, and not on each row.
  const lead = useMemo(() => sharedPrefix(models.map((one) => one.name)), [models]);
  const effortLead = useMemo(() => sharedPrefix(efforts.map((one) => one.name)), [efforts]);
  const bare = (name: string) => (lead !== "" && name.startsWith(lead) ? name.slice(lead.length) : name);
  const rows = useMemo(() => rowsOf(models, { query, current: model, recent, open }), [models, query, model, recent, open]);
  const [mark, setMark] = useState<string | null>(null);
  const root = useRef<HTMLDivElement | null>(null);
  const field = useRef<HTMLInputElement | null>(null);
  const list = useRef<HTMLDivElement | null>(null);
  /** Where the pointer last was, to tell its moving from the list moving under it. */
  const pointer = useRef({ x: -1, y: -1 });
  const searchable = models.length >= SEARCH_FROM;

  // The mark starts on the model in force, and stays on a row that is still listed.
  const marked_ = rows.find((row) => row.key === mark && row.t !== "head");
  const at =
    marked_ ??
    rows.find((row) => row.t === "model" && row.current && (query !== "" || row.key.startsWith("m:"))) ??
    rows.find((row) => row.t === "model") ??
    rows.find((row) => row.t === "group") ??
    null;

  useEffect(() => {
    (field.current ?? root.current)?.focus({ preventScroll: true });
  }, []);

  const fade = () => {
    const element = list.current;
    if (!element) return;
    const left = element.scrollHeight - element.scrollTop - element.clientHeight;
    element.style.setProperty("--fb", `${Math.max(0, Math.min(FADE_PX, left))}px`);
  };

  useLayoutEffect(fade, [rows]);

  // The marked row is kept in sight, under the heading that stays at the top.
  useLayoutEffect(() => {
    if (at === null) return;
    list.current?.querySelector<HTMLElement>(`[data-key="${CSS.escape(at.key)}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at?.key]);

  const toggle = (provider: string, to?: boolean) => {
    setOpen((before) => {
      const next = new Set(before);
      if (to ?? !next.has(provider)) next.add(provider);
      else next.delete(provider);
      return next;
    });
  };

  const cycleEffort = (by: 1 | -1) => {
    if (efforts.length < 2) return;
    const now = efforts.findIndex((one) => one.id === effort);
    const next = efforts[(Math.max(0, now) + by + efforts.length) % efforts.length];
    if (next) onEffort(next.id);
  };

  const onKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      setMark(moved(rows, at?.key ?? null, event.key === "ArrowDown" ? 1 : -1));
      return;
    }
    if (event.key === "Tab") {
      // The effort is one key away from the list, and the keyboard stays where it is.
      event.preventDefault();
      cycleEffort(event.shiftKey ? -1 : 1);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (at?.t === "group") toggle(at.provider);
      else if (at?.t === "model") onModel(at.model.id);
      return;
    }
    if (event.key === "Escape" && query !== "") {
      // What was typed goes first; the picker goes with the next press.
      event.preventDefault();
      event.stopPropagation();
      setQuery("");
      return;
    }
    const caret = field.current?.selectionStart ?? 0;
    if (event.key === "ArrowRight" && at?.t === "group" && !at.open) {
      event.preventDefault();
      toggle(at.provider, true);
    } else if (event.key === "ArrowLeft" && at?.t === "group" && at.open) {
      event.preventDefault();
      toggle(at.provider, false);
    } else if (event.key === "ArrowLeft" && at?.t === "model" && at.provider !== undefined && caret === 0 && query === "") {
      event.preventDefault();
      setMark(`g:${at.provider}`);
    }
  };

  const effortAt = efforts.findIndex((one) => one.id === effort);
  const hint =
    at?.t === "group" ? (at.open ? ["←", "collapse"] : ["→", "expand"]) : at?.t === "model" ? ["↵", "use"] : null;

  const draw = (row: Row) => {
    if (row.t === "head") {
      return (
        <div key={row.key} className="ca-mph" role="presentation">
          {row.label}
          <span className="ca-mpn">{row.count}</span>
        </div>
      );
    }
    const shared = {
      id: `ca-mp-${row.key}`,
      "data-key": row.key,
      role: "option" as const,
      "aria-selected": row.key === at?.key,
      tabIndex: -1,
      onPointerMove: (event: { clientX: number; clientY: number }) => {
        if (event.clientX === pointer.current.x && event.clientY === pointer.current.y) return;
        pointer.current = { x: event.clientX, y: event.clientY };
        if (row.key !== at?.key) setMark(row.key);
      },
    };
    if (row.t === "group") {
      return (
        <button key={row.key} type="button" className="ca-mpg" aria-expanded={row.open} {...shared} onClick={() => toggle(row.provider)}>
          <span className={cx("ca-mpc", row.open && "open")}>
            <Icon name="chevron" size={10} strokeWidth={2.4} />
          </span>
          <span className="ca-mpname">{row.label}</span>
          <span className="ca-mpn">{row.count}</span>
          {row.current ? <span className="ca-mpcur">current</span> : null}
        </button>
      );
    }
    return (
      <button
        key={row.key}
        type="button"
        className={cx("ca-mpi", row.provider !== undefined && "in")}
        title={row.model.description ?? row.model.name}
        {...shared}
        onClick={() => onModel(row.model.id)}
      >
        <span className="ca-mpname">
          {marked(bare(row.model.name), query).map((piece, index) => (piece.hit ? <mark key={index}>{piece.text}</mark> : piece.text))}
        </span>
        {row.where ? <span className="ca-mpw">{row.where}</span> : null}
        <span className="ca-chk">{row.current ? <Icon name="check" /> : null}</span>
      </button>
    );
  };

  return (
    <div ref={root} className="ca-mproot" tabIndex={-1} onKeyDown={onKey}>
      {searchable ? (
        <label className="ca-mps">
          <Icon name="search" size={13} />
          <input
            ref={field}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setMark(null);
            }}
            placeholder={`Search ${models.length} models${lead !== "" ? ` of ${lead.replace(/[/:\s]+$/, "")}` : ""}`}
            aria-label="Search the models"
            role="combobox"
            aria-expanded="true"
            aria-controls="ca-mp-list"
            aria-activedescendant={at ? `ca-mp-${at.key}` : undefined}
            autoComplete="off"
            spellCheck={false}
          />
        </label>
      ) : null}
      {models.length > 0 ? (
        <div ref={list} id="ca-mp-list" className={cx("ca-mpl", !searchable && "few")} role="listbox" aria-label="Models" onScroll={fade}>
          {rows.map(draw)}
          {query !== "" && rows.length === 1 ? (
            <div className="ca-mpe">
              No model matches <b>{query}</b>
            </div>
          ) : null}
        </div>
      ) : null}
      {options.length > 0 ? (
        <div className="ca-mpo">
          <Options options={options} onSet={onSetOption} />
        </div>
      ) : null}
      {efforts.length > 0 ? (
        <div className="ca-mpf">
          <div className="ca-mpfl">
            {effortLead !== "" ? effortLead.replace(/[/:\s]+$/, "") : "Effort"}
            {efforts.length > 1 && models.length > 0 ? <span className="ca-kbd">Tab</span> : null}
          </div>
          <div
            className="ca-eff"
            role="radiogroup"
            aria-label="Effort"
            style={{ "--n": efforts.length, "--i": Math.max(0, effortAt) } as never}
            data-set={effortAt >= 0}
          >
            <span className="ca-effi" aria-hidden="true" />
            {efforts.map((option) => (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={option.id === effort}
                title={option.description}
                tabIndex={-1}
                onClick={() => onEffort(option.id)}
              >
                {effortLead !== "" ? option.name.slice(effortLead.length) : option.name}
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {models.length > 0 ? (
        <div className="ca-mpk" aria-hidden="true">
          <span>
            <span className="ca-kbd">↑↓</span> move
          </span>
          {hint ? (
            <span>
              <span className="ca-kbd">{hint[0]}</span> {hint[1]}
            </span>
          ) : null}
          <span>
            <span className="ca-kbd">Esc</span> {query !== "" ? "clear" : "close"}
          </span>
        </div>
      ) : null}
    </div>
  );
}
