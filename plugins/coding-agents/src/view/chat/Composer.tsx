/**
 * The message box: what is being written and what goes with it, the agent's mode, how
 * full its context is, its model and effort, and the button that sends or stops.
 */

import { useView } from "@lume/plugin-kit";
import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, useCallback, useEffect, useRef, useState } from "react";

import { type Attachment, type Block, CALLS, type FileHit, type Meta } from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import { ContextPanel, fillOf, Ring } from "./pickers/ContextMeter.tsx";
import { Menu, Options } from "./pickers/Menu.tsx";
import { kindOf, ModeIcon, ModeMenu, PLACEHOLDERS } from "./pickers/ModeMenu.tsx";
import { ModelPicker } from "./pickers/ModelPicker.tsx";
import type { ChatActions } from "./store.ts";
import { Chip } from "./Transcript.tsx";

/** The most of a picture that is sent along, as base64: a call holds a megabyte. */
const IMAGE_MAX = 700_000;
/** How long a menu takes to go, where it was closed with the pointer. */
const LEAVE_MS = 120;
/** How long the mode or the model flickers on its button after it was picked. */
const SWAP_MS = 180;

type Pop = "attach" | "mode" | "context" | "model" | "options" | "mention" | "slash" | null;

function stillMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function Composer({
  meta,
  blocks,
  actions,
  draft,
  setDraft,
  focusKey,
  warnedBefore,
}: {
  meta: Meta;
  /** The conversation, for what fills the context. */
  blocks: readonly Block[];
  actions: ChatActions;
  /** The warning about a mode that asks nothing was put away before, in this view or another. */
  warnedBefore: boolean;
  draft: string;
  setDraft(text: string): void;
  /** Changes when the message box should take the keyboard, as after a quote. */
  focusKey: number;
}) {
  const view = useView();
  const [pop, setPop] = useState<Pop>(null);
  /** The menu that is open was opened with the pointer: it grows in, and shrinks out. */
  const [byPointer, setByPointer] = useState(false);
  const [leaving, setLeaving] = useState(false);
  /** Which of the buttons shows something that was just picked. */
  const [swapped, setSwapped] = useState<"mode" | "model" | null>(null);
  /** The warning about a mode that asks nothing was read and put away. */
  const [warned, setWarned] = useState(warnedBefore);
  const timers = useRef<{ leave?: number; swap?: number }>({});
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [hits, setHits] = useState<FileHit[]>([]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(0);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  /** The list a mention or a command is picked from, kept on its row picked by key. */
  const list = useRef<HTMLDivElement | null>(null);
  const asked = useRef(0);

  const busy = meta.phase === "working";
  const ready = meta.phase === "ready";
  const close = useCallback(() => {
    window.clearTimeout(timers.current.leave);
    setLeaving(false);
    setPop(null);
  }, []);
  /** Closes the menu that is open the way it was opened: at once, or shrinking away. */
  const dismiss = useCallback(() => {
    if (!byPointer || stillMotion()) {
      close();
      return;
    }
    setLeaving(true);
    window.clearTimeout(timers.current.leave);
    timers.current.leave = window.setTimeout(close, LEAVE_MS);
  }, [byPointer, close]);

  useEffect(() => {
    const held = timers.current;
    return () => {
      window.clearTimeout(held.leave);
      window.clearTimeout(held.swap);
    };
  }, []);

  const swap = (which: "mode" | "model") => {
    setSwapped(which);
    window.clearTimeout(timers.current.swap);
    timers.current.swap = window.setTimeout(() => setSwapped(null), SWAP_MS);
  };

  useEffect(() => {
    box.current?.focus({ preventScroll: true });
  }, [focusKey]);

  useEffect(() => view.onFocus(() => box.current?.focus({ preventScroll: true })), [view]);

  // The workspace's files whose names hold what was typed, for a mention or the menu.
  const search = pop === "mention" || pop === "attach";
  useEffect(() => {
    if (!search) return;
    asked.current += 1;
    const mine = asked.current;
    view.host.call<FileHit[]>(CALLS.files, { query }).then(
      (found) => {
        if (mine === asked.current) {
          setHits(found);
          setChosen(0);
        }
      },
      () => setHits([]),
    );
  }, [view, search, query]);

  const attachFile = (hit: FileHit) => {
    setAtts((current) => (current.some((att) => att.path === hit.path) ? current : [...current, { kind: "file", name: hit.path, path: hit.path }]));
  };

  const pickMention = (hit: FileHit) => {
    attachFile(hit);
    // The `@word` that was being typed goes: the file is attached in its place.
    const at = draft.lastIndexOf("@");
    if (at >= 0) setDraft(draft.slice(0, at));
    close();
    box.current?.focus();
  };

  const addImages = (files: Iterable<File>) => {
    for (const file of files) {
      if (!file.type.startsWith("image/")) continue;
      if (!meta.images) {
        actions.tell("This agent does not take pictures.");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const url = typeof reader.result === "string" ? reader.result : "";
        const data = url.slice(url.indexOf(",") + 1);
        if (data.length > IMAGE_MAX) {
          actions.tell(`${file.name || "That picture"} is too large to send along.`);
          return;
        }
        setAtts((current) => [
          ...current,
          { kind: "image", name: file.name || "pasted image", data, mime: file.type, meta: `${Math.round(file.size / 1024)} KB` },
        ]);
      };
      reader.readAsDataURL(file);
    }
  };

  const send = () => {
    const text = draft.trim();
    if (!ready || (text === "" && atts.length === 0)) return;
    const sent = atts;
    setDraft("");
    setAtts([]);
    close();
    void actions.send({ text, atts: sent }).then((ok) => {
      if (!ok) {
        // It did not go: what was written is put back.
        setDraft(text);
        setAtts(sent);
      }
    });
  };

  const cycleMode = () => {
    if (meta.modes.length < 2) return;
    const at = meta.modes.findIndex((mode) => mode.id === meta.mode);
    const next = meta.modes[(at + 1) % meta.modes.length];
    if (next) actions.set("mode", next.id);
  };

  const commands = pop === "slash" ? meta.commands.filter((command) => command.name.toLowerCase().startsWith(query.toLowerCase())) : [];
  const listLength = pop === "mention" ? hits.length : pop === "slash" ? commands.length : 0;

  // The row picked with the arrow keys stays in sight as the list scrolls.
  useEffect(() => {
    list.current?.querySelector(".kb")?.scrollIntoView({ block: "nearest" });
  }, [chosen, pop]);

  const onChange = (text: string) => {
    setDraft(text);
    const mention = /(^|\s)@([^\s@]*)$/.exec(text);
    const slash = /^\/([^\s]*)$/.exec(text);
    if (mention) {
      setQuery(mention[2] ?? "");
      setPop("mention");
    } else if (slash && meta.commands.length > 0) {
      setQuery(slash[1] ?? "");
      setChosen(0);
      setPop("slash");
    } else if (pop === "mention" || pop === "slash") {
      close();
    }
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((pop === "mention" || pop === "slash") && listLength > 0) {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setChosen((chosen + (event.key === "ArrowDown" ? 1 : listLength - 1)) % listLength);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        if (pop === "mention") {
          const hit = hits[chosen];
          if (hit) pickMention(hit);
        } else {
          const command = commands[chosen];
          if (command) {
            setDraft(`/${command.name} `);
            close();
          }
        }
        return;
      }
    }
    if (event.key === "Escape") {
      if (pop !== null) {
        event.preventDefault();
        close();
      } else if (busy) {
        event.preventDefault();
        actions.cancel();
      }
      return;
    }
    if (event.key === "Tab" && event.shiftKey) {
      event.preventDefault();
      cycleMode();
      return;
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files);
    if (files.some((file) => file.type.startsWith("image/"))) {
      event.preventDefault();
      addImages(files);
    }
  };

  const mode = meta.modes.find((one) => one.id === meta.mode);
  const model = meta.models.find((one) => one.id === meta.model);
  const effort = meta.efforts.find((one) => one.id === meta.effort);
  // Options about the model sit with the model; the rest have a menu of their own.
  const modelOptions = meta.options.filter((option) => option.category === "model_config");
  const otherOptions = meta.options.filter((option) => option.category !== "model_config");
  const ways = meta.signIn ?? [];
  const usage = meta.usage;
  const fill = fillOf(usage);
  const kind = kindOf(mode);
  // A mode that asks nothing is said once, where it is seen: on the message box itself.
  const unasked = kind === "auto" && (ready || busy);
  const placeholder =
    meta.phase === "starting"
      ? "Starting the agent…"
      : meta.phase === "stopped"
        ? "The agent is not running"
        : busy
          ? "The agent is working. Esc stops it"
          : (PLACEHOLDERS[kind] ?? mode?.description ?? `Message ${meta.agent?.label ?? "the agent"}. @ mentions a file`);

  const toggle = (which: Exclude<Pop, null>) => (event: MouseEvent) => {
    setQuery("");
    if (pop === which) {
      dismiss();
      return;
    }
    window.clearTimeout(timers.current.leave);
    setLeaving(false);
    // A press of the keyboard on the button counts no clicks.
    setByPointer(event.detail !== 0);
    setPop(which);
  };

  return (
    <div className="ca-cwrap">
      <div className={cx("ca-card", unasked && "auto")}>
        {pop === "attach" ? (
          <Menu side="left" label="Attach" onClose={close} entered={byPointer}>
            <button
              type="button"
              className="ca-mi"
              onClick={() => {
                picker.current?.click();
                close();
              }}
            >
              <span className="ca-mic">
                <Icon name="file" />
              </span>
              Picture…
              <span className="ca-rt">{meta.images ? "or paste one" : "not taken by this agent"}</span>
            </button>
            <hr className="ca-hr" />
            <div className="ca-psearch">
              <input
                autoFocus
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search the workspace's files…  (or type @ in the message)"
                aria-label="Search the workspace's files"
              />
            </div>
            <div role="listbox">
              {hits.map((hit) => {
                const attached = atts.some((att) => att.path === hit.path);
                return (
                  <button key={hit.path} type="button" className="ca-mi" role="option" aria-selected={attached} onClick={() => attachFile(hit)}>
                    <span className="ca-mic">
                      <Icon name={hit.dir ? "folder" : "file"} />
                    </span>
                    <span className="ca-mono ca-n">{hit.path}</span>
                    {attached ? <span className="ca-rt">attached</span> : null}
                  </button>
                );
              })}
              {hits.length === 0 ? (
                <div className="ca-mi ca-dis">
                  <span className="ca-d">{query === "" ? "This workspace has no folder set, or it is empty" : `No files match “${query}”`}</span>
                </div>
              ) : null}
            </div>
          </Menu>
        ) : null}
        {pop === "mention" ? (
          <Menu side="left" label="Mention a file" onClose={close}>
            <div className="ca-gh">
              Mention a file{" "}
              <span className="ca-ghr">
                <span className="ca-kbd">↵</span> attach
              </span>
            </div>
            <div role="listbox" ref={list}>
              {hits.map((hit, index) => (
                <button
                  key={hit.path}
                  type="button"
                  className={cx("ca-mi", index === chosen && "kb")}
                  role="option"
                  aria-selected={index === chosen}
                  tabIndex={-1}
                  onClick={() => pickMention(hit)}
                >
                  <span className="ca-mic">
                    <Icon name={hit.dir ? "folder" : "file"} />
                  </span>
                  <span className="ca-mono ca-n">{hit.path}</span>
                </button>
              ))}
              {hits.length === 0 ? (
                <div className="ca-mi ca-dis">
                  <span className="ca-d">No files match “{query}”</span>
                </div>
              ) : null}
            </div>
          </Menu>
        ) : null}
        {pop === "slash" && commands.length > 0 ? (
          <Menu side="left" label="Commands of the agent" onClose={close} className="ca-slash">
            <div className="ca-gh">
              Commands
              <span className="ca-ghr">
                <span className="ca-kbd">↑↓</span> choose <span className="ca-kbd">↵</span> use
              </span>
            </div>
            <div className="ca-slashl" role="listbox" ref={list}>
              {commands.map((command, index) => (
                <button
                  key={command.name}
                  type="button"
                  className={cx("ca-mi", "ca-slr", index === chosen && "kb")}
                  role="option"
                  aria-selected={index === chosen}
                  tabIndex={-1}
                  title={command.description ?? undefined}
                  onClick={() => {
                    setDraft(`/${command.name} `);
                    close();
                    box.current?.focus();
                  }}
                >
                  <span className="ca-sln">
                    <span className="ca-mono">/{command.name}</span>
                    {command.hint ? <span className="ca-slh">{command.hint}</span> : null}
                  </span>
                  {command.description ? <span className="ca-sld">{command.description}</span> : null}
                </button>
              ))}
            </div>
          </Menu>
        ) : null}
        {pop === "mode" ? (
          <Menu side="left" label="Permission mode" onClose={dismiss} className="ca-modepop" entered={byPointer} leaving={leaving}>
            <ModeMenu
              modes={meta.modes}
              value={meta.mode}
              onPick={(id) => {
                if (id !== meta.mode) {
                  actions.set("mode", id);
                  if (byPointer) swap("mode");
                }
                dismiss();
                box.current?.focus();
              }}
            />
          </Menu>
        ) : null}
        {pop === "context" && usage && fill ? (
          <Menu side="right" label="Context usage" role="dialog" onClose={dismiss} entered={byPointer} leaving={leaving}>
            <ContextPanel usage={usage} fill={fill} model={model?.name} blocks={blocks} />
          </Menu>
        ) : null}
        {pop === "model" ? (
          <Menu side="right" label="Choose a model" role="dialog" onClose={dismiss} className="ca-mp" entered={byPointer} leaving={leaving}>
            <ModelPicker
              models={meta.models}
              model={meta.model}
              recent={meta.recent ?? []}
              efforts={meta.efforts}
              effort={meta.effort}
              options={modelOptions}
              onModel={(id) => {
                if (id !== meta.model) {
                  actions.set("model", id);
                  if (byPointer) swap("model");
                }
                dismiss();
                box.current?.focus();
              }}
              onEffort={(id) => {
                if (id !== meta.effort) actions.set("effort", id);
              }}
              onSetOption={actions.setOption}
            />
          </Menu>
        ) : null}
        {pop === "options" && (otherOptions.length > 0 || ways.length > 0) ? (
          <Menu side="right" label="Options of the agent" onClose={dismiss} entered={byPointer} leaving={leaving}>
            <div className="ca-opts">
              <Options options={otherOptions} onSet={actions.setOption} />
              {ways.length > 0 ? (
                <>
                  {otherOptions.length > 0 ? <hr className="ca-hr" /> : null}
                  <div className="ca-gh">Sign in again</div>
                  {ways.map((way) => (
                    <button
                      key={way.id}
                      type="button"
                      className="ca-mi"
                      role="menuitem"
                      onClick={() => {
                        actions.signIn(way.id);
                        close();
                      }}
                    >
                      <span className="ca-mt">
                        <span className="ca-ml">{way.name}</span>
                        <span className="ca-d">{way.kind === "terminal" && way.runs ? `Runs ${way.runs} in a terminal` : (way.description ?? "")}</span>
                      </span>
                    </button>
                  ))}
                </>
              ) : null}
            </div>
          </Menu>
        ) : null}

        {atts.length > 0 ? (
          <div className="ca-chips">
            {atts.map((att, index) => (
              <Chip key={`${att.name}:${index}`} att={att} onRemove={() => setAtts(atts.filter((_, at) => at !== index))} />
            ))}
          </div>
        ) : null}
        {unasked && !warned ? (
          <div className="ca-awarn" role="status">
            <span>
              {mode?.name ?? "This mode"} runs edits and commands without asking. <span className="ca-kbd">shift+tab</span> switches back.
            </span>
            <button type="button" className="ca-x" onClick={() => {
                setWarned(true);
                actions.autoWarned();
              }}
              aria-label="Dismiss">
              <Icon name="x" size={12} />
            </button>
          </div>
        ) : null}
        <textarea
          ref={box}
          className="ca-ta"
          rows={1}
          autoFocus
          value={draft}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={onKey}
          onPaste={onPaste}
          placeholder={placeholder}
          aria-label="Message"
        />
        <div className="ca-tb">
          <button type="button" className="ca-ibtn" data-pop aria-expanded={pop === "attach"} onClick={toggle("attach")} aria-label="Attach a file of the workspace or a picture" title="Attach">
            <Icon name="attach" size={15} />
          </button>
          {meta.modes.length > 0 ? (
            <button
              type="button"
              className={cx("ca-ibtn", "ca-modeb", swapped === "mode" && "ca-swap")}
              data-pop
              aria-haspopup="menu"
              aria-expanded={pop === "mode"}
              onClick={toggle("mode")}
              aria-label={`Permission mode: ${mode?.name ?? meta.mode ?? ""}`}
              title="Permission mode (shift+tab)"
            >
              <ModeIcon mode={mode} />
              <span className="ca-lbl">{mode?.name ?? meta.mode}</span>
            </button>
          ) : null}
          <span className="ca-grow" />
          {fill ? (
            <button
              type="button"
              className="ca-ibtn ca-ctxb"
              data-pop
              aria-haspopup="dialog"
              aria-expanded={pop === "context"}
              onClick={toggle("context")}
              aria-label={`Context ${fill.percent}% used`}
              title={`${fill.percent}% of the context is in use`}
            >
              <Ring fill={fill} />
              <span className="ca-lbl ca-ctxn" data-tone={fill.tone}>
                {fill.percent}%
              </span>
            </button>
          ) : null}
          {otherOptions.length > 0 || ways.length > 0 ? (
            <button
              type="button"
              className="ca-ibtn"
              data-pop
              aria-haspopup="menu"
              aria-expanded={pop === "options"}
              onClick={toggle("options")}
              aria-label="Options of the agent"
              title="Options"
            >
              <Icon name="sliders" size={15} />
            </button>
          ) : null}
          {meta.models.length > 0 || meta.efforts.length > 0 || modelOptions.length > 0 ? (
            <button
              type="button"
              className={cx("ca-ibtn", "ca-modelb", swapped === "model" && "ca-swap")}
              data-pop
              aria-haspopup="dialog"
              aria-expanded={pop === "model"}
              onClick={toggle("model")}
              aria-label={`Model and effort: ${model?.name ?? ""}${effort ? `, ${effort.name}` : ""}`}
              title={model?.name ?? "Model"}
            >
              <span className="ca-mname">{model?.name ?? meta.model ?? "Model"}</span>
              {effort ? <span className="ca-effl">· {effort.name}</span> : null}
              <span className={cx("ca-chv", pop === "model" && "open")}>
                <Icon name="chevron" size={11} strokeWidth={2.2} />
              </span>
            </button>
          ) : null}
          {busy ? (
            <button type="button" className="ca-send stop" onClick={actions.cancel} aria-label="Stop the agent">
              <svg width="11" height="11" viewBox="0 0 24 24" aria-hidden="true">
                <rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" />
              </svg>
            </button>
          ) : (
            <button type="button" className="ca-send" onClick={send} disabled={!ready || (draft.trim() === "" && atts.length === 0)} aria-label="Send">
              <Icon name="send" size={15} strokeWidth={2.4} />
            </button>
          )}
        </div>
      </div>
      <input
        ref={picker}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(event) => {
          addImages(Array.from(event.target.files ?? []));
          event.target.value = "";
        }}
      />
    </div>
  );
}
