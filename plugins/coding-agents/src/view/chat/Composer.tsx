/**
 * The message box: what is being written and what goes with it, the agent's mode, how
 * full its context is, its model and effort, and the button that sends or stops.
 */

import { useView } from "@lume/plugin-kit";
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { type AgentOption, type Attachment, CALLS, type FileHit, type Meta, type Mode } from "../../shared.ts";
import { cx, Icon } from "../common.tsx";
import { type ChatActions, short } from "./store.ts";
import { Chip } from "./Transcript.tsx";

/** The most of a picture that is sent along, as base64: a call holds a megabyte. */
const IMAGE_MAX = 700_000;

type Pop = "attach" | "mode" | "context" | "model" | "options" | "mention" | "slash" | null;

function Menu({ children, side, label, onClose, wide }: { children: ReactNode; side: "left" | "right"; label: string; onClose(): void; wide?: boolean }) {
  const element = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const away = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (element.current && target && !element.current.contains(target) && !target.closest("[data-pop]")) onClose();
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [onClose]);
  return (
    <div
      ref={element}
      className={cx("ca-pop", side === "left" ? "ca-pl0" : "ca-pr0", wide && "ca-modepop")}
      role="menu"
      aria-label={label}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onClose();
        }
      }}
    >
      {children}
    </div>
  );
}

function Radio({ options, value, onPick, twoLines }: { options: readonly Mode[]; value: string | undefined; onPick(id: string): void; twoLines?: boolean }) {
  return (
    <>
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          className={cx("ca-mi", twoLines && "ca-mrow")}
          role="menuitemradio"
          aria-checked={option.id === value}
          onClick={() => onPick(option.id)}
        >
          <span className="ca-mt">
            <span className="ca-ml">{option.name}</span>
            {option.description ? <span className="ca-d">{option.description}</span> : null}
          </span>
          <span className="ca-chk">{option.id === value ? <Icon name="check" /> : null}</span>
        </button>
      ))}
    </>
  );
}

/** The agent's own options: one that is on or off as a switch, one with values as a list. */
function Options({ options, onSet }: { options: readonly AgentOption[]; onSet(id: string, value: string | boolean): void }) {
  return (
    <>
      {options.map((option, index) =>
        option.type === "boolean" ? (
          <button
            key={option.id}
            type="button"
            className="ca-mi"
            role="menuitemcheckbox"
            aria-checked={option.value === true}
            onClick={() => onSet(option.id, option.value !== true)}
          >
            <span className="ca-mt">
              <span className="ca-ml">{option.name}</span>
              {option.description ? <span className="ca-d">{option.description}</span> : null}
            </span>
            <span className="ca-switch" aria-hidden="true" />
          </button>
        ) : (
          <div key={option.id} role="group" aria-label={option.name}>
            {index > 0 ? <hr className="ca-hr" /> : null}
            <div className="ca-gh" title={option.description}>
              {option.name}
            </div>
            <Radio options={option.choices ?? []} value={typeof option.value === "string" ? option.value : undefined} onPick={(id) => onSet(option.id, id)} />
          </div>
        ),
      )}
    </>
  );
}

function Ring({ fraction }: { fraction: number }) {
  const round = 2 * Math.PI * 7;
  const tone = fraction >= 0.9 ? "var(--lume-color-status-danger)" : fraction >= 0.7 ? "var(--lume-color-status-warning)" : "var(--lume-color-accent)";
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <circle cx="9" cy="9" r="7" fill="none" stroke="var(--lume-color-border)" strokeWidth="2.4" />
      <circle
        cx="9"
        cy="9"
        r="7"
        fill="none"
        stroke={tone}
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeDasharray={`${Math.min(1, fraction) * round} ${round}`}
        transform="rotate(-90 9 9)"
        style={{ transition: "stroke-dasharray 240ms cubic-bezier(.23,1,.32,1)" }}
      />
    </svg>
  );
}

export function Composer({
  meta,
  actions,
  draft,
  setDraft,
  focusKey,
}: {
  meta: Meta;
  actions: ChatActions;
  draft: string;
  setDraft(text: string): void;
  /** Changes when the message box should take the keyboard, as after a quote. */
  focusKey: number;
}) {
  const view = useView();
  const [pop, setPop] = useState<Pop>(null);
  const [atts, setAtts] = useState<Attachment[]>([]);
  const [hits, setHits] = useState<FileHit[]>([]);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState(0);
  const box = useRef<HTMLTextAreaElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const asked = useRef(0);

  const busy = meta.phase === "working";
  const ready = meta.phase === "ready";
  const close = useCallback(() => setPop(null), []);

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
  const fraction = usage?.used !== undefined && usage.size ? usage.used / usage.size : null;
  const placeholder =
    meta.phase === "starting"
      ? "Starting the agent…"
      : meta.phase === "stopped"
        ? "The agent is not running"
        : busy
          ? "The agent is working. Esc stops it"
          : (mode?.description ?? `Message ${meta.agent?.label ?? "the agent"}. @ mentions a file`);

  const toggle = (which: Exclude<Pop, null>) => () => {
    setQuery("");
    setPop(pop === which ? null : which);
  };

  return (
    <div className="ca-cwrap">
      <div className="ca-card">
        {pop === "attach" ? (
          <Menu side="left" label="Attach" onClose={close}>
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
            <div role="listbox">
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
          <Menu side="left" label="Commands of the agent" onClose={close}>
            <div className="ca-gh">Commands</div>
            <div role="listbox">
              {commands.slice(0, 12).map((command, index) => (
                <button
                  key={command.name}
                  type="button"
                  className={cx("ca-mi", index === chosen && "kb")}
                  role="option"
                  aria-selected={index === chosen}
                  tabIndex={-1}
                  onClick={() => {
                    setDraft(`/${command.name} `);
                    close();
                    box.current?.focus();
                  }}
                >
                  <span className="ca-mono">/{command.name}</span>
                  <span className="ca-d ca-n">{command.description ?? command.hint ?? ""}</span>
                </button>
              ))}
            </div>
          </Menu>
        ) : null}
        {pop === "mode" ? (
          <Menu side="left" label="Mode" onClose={close} wide>
            <Radio
              options={meta.modes}
              value={meta.mode}
              twoLines
              onPick={(id) => {
                actions.set("mode", id);
                close();
              }}
            />
            <div className="ca-mfoot">
              <span className="ca-kbd">shift+tab</span> cycles modes from the message box
            </div>
          </Menu>
        ) : null}
        {pop === "context" && usage ? (
          <Menu side="right" label="Context" onClose={close}>
            <div className="ca-gh">
              Context
              <span className="ca-ghr">{usage.size ? `${short(usage.size)} tokens` : ""}</span>
            </div>
            {fraction !== null ? (
              <div className="ca-cbar">
                <span style={{ width: `${Math.min(100, fraction * 100)}%` }} />
              </div>
            ) : null}
            {usage.used !== undefined ? (
              <div className="ca-crow">
                In use<span className="ca-cv">{short(usage.used)}</span>
              </div>
            ) : null}
            {usage.used !== undefined && usage.size ? (
              <div className="ca-crow">
                Free<span className="ca-cv">{short(Math.max(0, usage.size - usage.used))}</span>
              </div>
            ) : null}
            {usage.cost ? (
              <div className="ca-crow">
                Cost so far<span className="ca-cv">{usage.cost}</span>
              </div>
            ) : null}
            {fraction !== null && fraction >= 0.9 ? <div className="ca-cwarn">The context is nearly full. The agent will summarise what came before.</div> : null}
          </Menu>
        ) : null}
        {pop === "model" ? (
          <Menu side="right" label="Model and effort" onClose={close}>
            {meta.models.length > 0 ? (
              <>
                <div className="ca-gh">Model</div>
                <Radio
                  options={meta.models}
                  value={meta.model}
                  onPick={(id) => {
                    actions.set("model", id);
                    close();
                  }}
                />
              </>
            ) : null}
            {meta.efforts.length > 0 ? (
              <>
                {meta.models.length > 0 ? <hr className="ca-hr" /> : null}
                <div className="ca-gh">Effort</div>
                <div className="ca-eff" role="radiogroup" aria-label="Effort">
                  {meta.efforts.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      role="radio"
                      aria-checked={option.id === meta.effort}
                      aria-pressed={option.id === meta.effort}
                      onClick={() => actions.set("effort", option.id)}
                    >
                      {option.name}
                    </button>
                  ))}
                </div>
              </>
            ) : null}
            {modelOptions.length > 0 ? (
              <>
                {meta.models.length > 0 || meta.efforts.length > 0 ? <hr className="ca-hr" /> : null}
                <Options options={modelOptions} onSet={actions.setOption} />
              </>
            ) : null}
          </Menu>
        ) : null}
        {pop === "options" && (otherOptions.length > 0 || ways.length > 0) ? (
          <Menu side="right" label="Options of the agent" onClose={close}>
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
          <button type="button" className="ca-ibtn" data-pop onClick={toggle("attach")} aria-label="Attach a file of the workspace or a picture" title="Attach">
            <Icon name="attach" size={15} />
          </button>
          {meta.modes.length > 0 ? (
            <button type="button" className="ca-ibtn ca-modeb" data-pop onClick={toggle("mode")} aria-label={`Mode: ${mode?.name ?? meta.mode ?? ""}`} title="Mode (shift+tab)">
              <Icon name="shield" size={15} />
              <span className="ca-lbl">{mode?.name ?? meta.mode}</span>
            </button>
          ) : null}
          <span className="ca-grow" />
          {fraction !== null ? (
            <button
              type="button"
              className="ca-ibtn"
              data-pop
              onClick={toggle("context")}
              aria-label={`Context ${Math.round(fraction * 100)}% used`}
              title="How full the agent's context is"
            >
              <Ring fraction={fraction} />
              <span className="ca-lbl">{Math.round(fraction * 100)}%</span>
            </button>
          ) : null}
          {otherOptions.length > 0 || ways.length > 0 ? (
            <button type="button" className="ca-ibtn" data-pop onClick={toggle("options")} aria-label="Options of the agent" title="Options">
              <Icon name="sliders" size={15} />
            </button>
          ) : null}
          {meta.models.length > 0 || meta.efforts.length > 0 || modelOptions.length > 0 ? (
            <button type="button" className="ca-ibtn ca-modelb" data-pop onClick={toggle("model")} aria-label={`Model and effort: ${model?.name ?? ""}`} title={model?.name ?? "Model"}>
              <span className="ca-mname">{model?.name ?? meta.model ?? "Model"}</span>
              {effort ? <span className="ca-effl">· {effort.name}</span> : null}
              <span className="ca-chv">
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
