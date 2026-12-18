/**
 * Pipelines: coding agents run one after another or side by side, each handing the
 * next a note of what it did, on whichever machine each is.
 *
 * The agents themselves are Coding agents' to know: which panes hold one, how each
 * stands, how one is told something. This code keeps the pipelines and their runs,
 * watches the agents of a run, reads the note each writes as it finishes, and passes it
 * on: at once, or after the developer has read it. How a run moves is decided in
 * `host/engine.ts`, which reaches nothing; what is done about it is done here.
 *
 * While a run is under way a timer keeps this code running. With none, it is stopped
 * like any plugin's code that does nothing, and what it kept is read again when a view
 * or a command starts it.
 */

import {
  begun,
  deliver,
  type Effect,
  finish,
  newRun,
  notesWanted,
  notSent,
  nudged,
  panesOf,
  problemOf,
  retry,
  runStep,
  skip,
  stepOf,
  stop,
  tick,
  waitingCount,
  withExcerpt,
} from "./host/engine.ts";
import { readHome, writeHome } from "./host/files.ts";
import { beginText, handoffFile, handoffPath, notePath, nudgeText, tail } from "./host/notes.ts";
import {
  AGENTS,
  type AgentChoice,
  CALLS,
  EVENTS,
  type HandOff,
  type MachineChoice,
  type Pipeline,
  type Run,
  type Shown,
  type StartChoice,
  type Step,
  VIEWS,
} from "./shared.ts";

const PIPELINES_KEY = "pipelines";
const RUNS_KEY = "runs";
/** How many runs that ended are kept to look back at. */
const RUNS_KEPT = 8;
/** How often a run's agents are looked at while it is under way. */
const LOOK_MS = 4000;
/** How long the developer's word for a run's sends lasts, in minutes. */
const PERMIT_MINUTES = 4 * 60;
/** How long one send is waited on before it is taken to have failed. */
const SEND_WAIT_MS = 3 * 60_000;
/** The most text told to an agent at once, as Coding agents takes it. */
const TEXT_MAX = 60 * 1024;

/** An agent session as Coding agents tells of it; what is used of it here. */
interface Session {
  readonly key: string;
  readonly pane: string;
  readonly kind: "chat" | "terminal";
  readonly label: string;
  readonly title: string;
  readonly state: string;
  readonly place?: { readonly machine: string; readonly label: string };
}

let pipelines: Pipeline[] = [];
let runs: Run[] = [];
let sessions: Session[] = [];
/** Whether Coding agents answered when last asked. */
let ready = false;
let loaded: Promise<void> | null = null;
let ask: { from: string; nonce: number } | undefined;
let looking: number | null = null;
let looks = 0;
/** The panes whose header shows a step, with what it shows. */
const headers = new Map<string, string>();

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function codeOf(error: unknown): string {
  return error instanceof lume.LumeError ? error.code : "failed";
}

function fail(message: string): never {
  throw new lume.LumeError("invalid", message);
}

function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

function pause(ms: number): Promise<void> {
  return new Promise((resolve) => lume.timers.setTimeout(() => resolve(), ms));
}

// ---------------------------------------------------------------------------------
// What is kept
// ---------------------------------------------------------------------------------

function load(): Promise<void> {
  loaded ??= (async () => {
    const keptPipelines = (await lume.kv.get(PIPELINES_KEY).catch(() => null)) as Pipeline[] | null;
    const keptRuns = (await lume.kv.get(RUNS_KEY).catch(() => null)) as Run[] | null;
    pipelines = Array.isArray(keptPipelines) ? keptPipelines : [];
    // A message that was on its way when the code stopped did not arrive.
    runs = (Array.isArray(keptRuns) ? keptRuns : []).map((run) => ({
      ...run,
      steps: run.steps.map((step) => {
        const { sending: _sending, ...rest } = step;
        return rest;
      }),
    }));
  })();
  return loaded;
}

async function keepRuns(): Promise<void> {
  const live = runs.filter((run) => run.state === "running");
  const over = runs.filter((run) => run.state !== "running").slice(-RUNS_KEPT);
  runs = [...over, ...live].sort((a, b) => a.began - b.began);
  await lume.kv.set(RUNS_KEY, runs as never).catch((error: unknown) => lume.log.warn(`the runs were not kept: ${messageOf(error)}`));
}

function runOf(id: string): Run | undefined {
  return runs.find((run) => run.id === id);
}

/** Puts a run in place of the one it was, and has everything that shows it follow. */
async function setRun(run: Run): Promise<void> {
  runs = runs.some((one) => one.id === run.id) ? runs.map((one) => (one.id === run.id ? run : one)) : [...runs, run];
  await keepRuns();
  await told();
}

/**
 * One thing at a time: a run is read, moved on and kept without another change coming
 * between. What takes long (telling an agent, reading a file elsewhere) is done outside
 * this, and comes back in to say how it went.
 */
let line: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = line.then(work, work);
  line = next.catch(() => undefined);
  return next;
}

// ---------------------------------------------------------------------------------
// The agents
// ---------------------------------------------------------------------------------

async function readSessions(): Promise<void> {
  try {
    sessions = (await lume.services.call(AGENTS, "sessions")) as unknown as Session[];
    ready = true;
  } catch (error) {
    sessions = [];
    ready = false;
    lume.log.warn(`Coding agents did not say its sessions: ${messageOf(error)}`);
  }
}

function sessionIn(pane: string | undefined): Session | undefined {
  return pane === undefined ? undefined : sessions.find((one) => one.pane === pane);
}

/** The pane a step's agent is in, once that is known. */
function paneOf(run: Run, step: Step): string | undefined {
  return runStep(run, step.id)?.pane ?? (step.target.kind === "pane" ? step.target.pane : undefined);
}

/** Where a step's agent is: the machine's id, or undefined for this one. */
function machineOf(run: Run, step: Step): string | undefined {
  const session = sessionIn(paneOf(run, step));
  if (session) return session.place?.machine;
  return step.target.kind === "start" ? step.target.machine : undefined;
}

/** A step's agent and where it is, as a note's heading says. */
function byOf(run: Run, id: string): string {
  const step = stepOf(run.pipeline, id);
  if (!step) return "an agent";
  const session = sessionIn(paneOf(run, step));
  if (session) return `${session.label}, ${session.place?.label ?? "this PC"}`;
  return step.target.kind === "start" ? `${step.target.label}, ${step.target.machineLabel ?? "this PC"}` : "an agent";
}

async function outcomeOf(ticket: string): Promise<void> {
  const until = Date.now() + SEND_WAIT_MS;
  for (;;) {
    const outcome = (await lume.services.call(AGENTS, "outcome", { ticket })) as { state: string; message?: string };
    if (outcome.state === "sent") return;
    if (outcome.state === "declined") throw new lume.LumeError("denied", "You did not let it be sent.");
    if (outcome.state === "failed") throw new lume.LumeError("failed", outcome.message ?? "It could not be sent.");
    if (Date.now() > until) throw new lume.LumeError("timed_out", "It was not sent in time.");
    await pause(200);
  }
}

/**
 * Tells an agent something and waits until it went. Under the run's permit nothing is
 * asked; without one the developer is shown the text first, as for any send.
 */
async function send(pane: string, text: string, permit: string | undefined): Promise<void> {
  const sent = (await lume.services.call(AGENTS, "send", {
    pane,
    text: text.slice(0, TEXT_MAX),
    ...(permit !== undefined ? { permit } : {}),
  })) as { ticket: string };
  await outcomeOf(sent.ticket);
}

// ---------------------------------------------------------------------------------
// Moving a run on
// ---------------------------------------------------------------------------------

/** Changes a run, if it is still there, with nothing coming between. */
function update(id: string, change: (run: Run) => Run): Promise<void> {
  return inTurn(async () => {
    const now = runOf(id);
    if (!now) return;
    const next = change(now);
    if (next !== now) await setRun(next);
  });
}

/** Looks at every run under way: how its agents stand, which notes are written, and what follows. */
async function look(): Promise<void> {
  await load();
  if (!runs.some((run) => run.state === "running")) return;
  await readSessions();
  if (!ready) return;
  looks += 1;
  const agents = new Map(sessions.map((one) => [one.pane, one.state]));
  for (const { id } of runs.filter((run) => run.state === "running")) {
    const before = runOf(id);
    if (!before) continue;
    // A note its step has been asked for and still owes is looked for less often.
    const wanted = notesWanted(before, agents).filter((step) => runStep(before, step)?.needs !== "note" || looks % 5 === 0);
    const notes = new Map<string, string | null>();
    for (const stepId of wanted) {
      const step = stepOf(before.pipeline, stepId);
      if (!step) continue;
      try {
        notes.set(stepId, await readHome(machineOf(before, step), notePath(before.id, stepId)));
      } catch (error) {
        lume.log.warn(`the note of "${step.name}" could not be read: ${messageOf(error)}`);
      }
    }
    const effects = await inTurn(async () => {
      const now = runOf(id);
      if (!now) return [];
      const moved = tick(now, { now: Date.now(), agents, notes });
      if (moved.run !== now) await setRun(moved.run);
      return moved.effects;
    });
    // In order: what a step's agent last said is kept before the next step is handed it.
    for (const effect of effects) await carryOut(id, effect);
  }
}

function lookSoon(): void {
  void look().catch((error: unknown) => lume.log.warn(messageOf(error)));
}

async function carryOut(id: string, effect: Effect): Promise<void> {
  const run = runOf(id);
  if (!run) return;
  switch (effect.type) {
    case "begin":
      void begin(id, effect.step);
      return;
    case "nudge":
      void nudge(id, effect.step);
      return;
    case "excerpt":
      await keepExcerpt(id, effect.step);
      return;
    case "review": {
      const step = stepOf(run.pipeline, effect.step);
      await lume.ui
        .toast(`"${run.pipeline.name}": the handoff to "${step?.name ?? "the next step"}" is ready for you to read.`.slice(0, 300), "info")
        .catch(() => {});
      return;
    }
    case "ended": {
      if (run.permit !== undefined) await lume.services.call(AGENTS, "permit.end", { permit: run.permit }).catch(() => {});
      const words = effect.state === "done" ? "is done" : effect.state === "failed" ? "could not go on" : "was stopped";
      await lume.ui
        .toast(`The pipeline "${run.pipeline.name}" ${words}.`.slice(0, 300), effect.state === "failed" ? "warning" : "info")
        .catch(() => {});
      return;
    }
  }
}

/** What a step is handed: written to a file where its agent is, or else given with the text. */
async function handed(run: Run, step: Step): Promise<{ file?: string; inline?: string }> {
  const file = handoffFile(run, step, (from) => byOf(run, from));
  if (file === null) return {};
  const path = handoffPath(run.id, step.id);
  try {
    await writeHome(machineOf(run, step), path, file);
    return { file: path };
  } catch {
    // On this machine the folder may not be there, and it cannot be made from here.
    return { inline: file };
  }
}

/** Hands a step what came before it and its work. */
async function begin(id: string, stepId: string): Promise<void> {
  const run = runOf(id);
  const step = run && stepOf(run.pipeline, stepId);
  if (!run || !step) return;
  try {
    const text = beginText(run, step, await handed(run, step));
    if (step.target.kind === "pane") {
      const pane = step.target.pane;
      await send(pane, text, run.permit);
      await update(id, (now) => begun(now, stepId, pane, Date.now()));
      return;
    }
    const target = step.target;
    const started = (await lume.services.call(AGENTS, "start", {
      ...(target.profile !== undefined ? { profile: target.profile } : {}),
      ...(target.agent !== undefined ? { agent: target.agent } : {}),
      ...(target.cwd !== undefined ? { cwd: target.cwd } : {}),
      ...(target.machine !== undefined ? { machine: target.machine, label: target.machineLabel ?? target.machine } : {}),
      text: text.slice(0, TEXT_MAX),
    })) as { ticket?: string; pane: string };
    await update(id, (now) => begun(now, stepId, started.pane, Date.now()));
    // The new agent takes its message once it is ready, which may be a while.
    if (started.ticket !== undefined) {
      await outcomeOf(started.ticket).catch((error: unknown) =>
        update(id, (now) =>
          runStep(now, stepId)?.state === "running"
            ? { ...now, steps: now.steps.map((one) => (one.id === stepId ? { ...one, state: "failed" as const, message: messageOf(error) } : one)) }
            : now,
        ),
      );
    }
  } catch (error) {
    const again = codeOf(error) === "agents.busy" || codeOf(error) === "agents.blocked";
    await update(id, (now) => notSent(now, stepId, again, messageOf(error)));
  }
}

/** Asks a step's agent for the note it owes. */
async function nudge(id: string, stepId: string): Promise<void> {
  const run = runOf(id);
  const step = run && stepOf(run.pipeline, stepId);
  const pane = run && runStep(run, stepId)?.pane;
  if (!run || !step || pane === undefined) return;
  try {
    // An agent this run opened is not under its permit, which names the panes that were
    // open when the run began: the developer is shown what it is asked.
    await send(pane, nudgeText(run, step), step.target.kind === "pane" ? run.permit : undefined);
    await update(id, (now) => nudged(now, stepId));
  } catch (error) {
    await update(id, (now) => notSent(now, stepId, false, messageOf(error)));
  }
}

/** Keeps the end of what a step's agent said or showed, for the step that asked for it. */
async function keepExcerpt(id: string, stepId: string): Promise<void> {
  const session = sessionIn(runOf(id)?.steps.find((one) => one.id === stepId)?.pane);
  if (!session) return;
  try {
    const said =
      session.kind === "chat"
        ? (((await lume.services.call(AGENTS, "reply", { key: session.key })) as { text?: string }).text ?? "")
        : await lume.panes.text(session.pane);
    const excerpt = tail(said);
    if (excerpt !== "") await update(id, (now) => withExcerpt(now, stepId, excerpt));
  } catch (error) {
    lume.log.warn(`the end of a session could not be read: ${messageOf(error)}`);
  }
}

/** Keeps looking while a run is under way, and stops when none is. */
function follow(): void {
  const live = runs.some((run) => run.state === "running");
  if (live && looking === null) {
    looking = lume.timers.setInterval(lookSoon, LOOK_MS);
  } else if (!live && looking !== null) {
    lume.timers.clearInterval(looking);
    looking = null;
  }
}

// ---------------------------------------------------------------------------------
// What is shown
// ---------------------------------------------------------------------------------

const STATE_WORDS: Readonly<Record<string, string>> = {
  waiting: "waiting",
  review: "handoff to read",
  starting: "starting",
  running: "working",
  done: "done",
  failed: "failed",
  skipped: "skipped",
};

function wordsOf(step: { state: string; needs?: string }): string {
  if (step.needs === "answer") return "needs your answer";
  if (step.needs === "note") return "owes its note";
  return STATE_WORDS[step.state] ?? step.state;
}

/** Has the views, the button in the top bar and the panes' headers show how things stand. */
async function told(): Promise<void> {
  follow();
  for (const view of VIEWS) await lume.views.post(view, EVENTS.changed, null).catch(() => {});
  const count = waitingCount(runs);
  const live = runs.filter((run) => run.state === "running").length;
  await lume.status
    .set("runs", {
      text: count > 0 ? String(count) : "",
      tooltip: count > 0 ? `Pipelines: ${count} waiting for you` : live > 0 ? `Pipelines: ${live} under way` : "Pipelines",
    })
    .catch(() => {});
  const now = new Map<string, string>();
  for (const run of runs.filter((one) => one.state === "running")) {
    for (const step of run.steps) {
      const of = stepOf(run.pipeline, step.id);
      const pane = of && paneOf(run, of);
      if (!of || pane === undefined || step.state === "done" || step.state === "skipped") continue;
      now.set(pane, `${of.name}: ${wordsOf(step)}`.slice(0, 60));
    }
  }
  for (const [pane, text] of now) {
    if (headers.get(pane) === text) continue;
    headers.set(pane, text);
    await lume.status.set("step", { text, tooltip: "Pipeline step" }, pane).catch(() => {});
  }
  for (const pane of [...headers.keys()]) {
    if (now.has(pane)) continue;
    headers.delete(pane);
    await lume.status.clear("step", pane).catch(() => {});
  }
}

async function shown(): Promise<Shown> {
  await load();
  await readSessions();
  const agents: AgentChoice[] = sessions.map((one) => ({
    pane: one.pane,
    label: one.label,
    title: one.title,
    state: one.state,
    host: one.place?.label ?? "This PC",
    ...(one.place ? { machine: one.place.machine } : {}),
  }));
  let starts: StartChoice[] = [];
  let machines: MachineChoice[] = [];
  if (ready) {
    const targets = (await lume.services.call(AGENTS, "targets").catch(() => null)) as { starts?: StartChoice[] } | null;
    starts = (targets?.starts ?? []).map((one) => ({
      agent: one.agent,
      label: one.label,
      ...(one.profile !== undefined ? { profile: one.profile } : {}),
    }));
    // A new agent can be opened here or in a distribution of WSL, and nowhere else.
    const known = await lume.machines.list().catch(() => []);
    machines = known.filter((one) => one.kind === "wsl").map((one) => ({ id: one.machine, label: one.label }));
  }
  return { pipelines, runs: [...runs].reverse(), agents, starts, machines, ready, ...(ask ? { ask } : {}) };
}

// ---------------------------------------------------------------------------------
// Starting a run
// ---------------------------------------------------------------------------------

/**
 * Starts a run. The developer is asked, once, for what it needs: to read and write the
 * notes on each other machine its agents are on, and to tell its agents things without
 * asking each time. Without the first the run cannot work; without the second it goes
 * on, and every message to an agent is shown to them first.
 */
async function start(pipeline: Pipeline): Promise<Run> {
  const problem = problemOf(pipeline);
  if (problem !== null) fail(problem);
  await readSessions();
  if (!ready) fail("Coding agents is not installed or not turned on: it is what knows the agents.");
  const panes = panesOf(pipeline);
  for (const pane of panes) {
    if (sessionIn(pane)) continue;
    const step = pipeline.steps.find((one) => one.target.kind === "pane" && one.target.pane === pane);
    fail(`No agent is running in the pane of "${step?.name ?? "a step"}" any more.`);
  }
  const busy = runs.find((run) => run.state === "running" && panesOf(run.pipeline).some((pane) => panes.includes(pane)));
  if (busy) fail(`One of these agents is in the run of "${busy.pipeline.name}", which is still under way.`);
  const elsewhere = new Map<string, string>();
  for (const step of pipeline.steps) {
    if (step.target.kind === "pane") {
      const place = sessionIn(step.target.pane)?.place;
      if (place) elsewhere.set(place.machine, place.label);
    } else if (step.target.machine !== undefined) {
      elsewhere.set(step.target.machine, step.target.machineLabel ?? step.target.machine);
    }
  }
  if (elsewhere.size > 0) {
    const known = await lume.machines.list().catch(() => []);
    for (const [machine, label] of elsewhere) {
      if (known.some((one) => one.machine === machine && one.allowed)) continue;
      const allowed = await lume.machines.allow(machine, `Read and write the handoff notes of "${pipeline.name}" in ~/.lume/handoffs there.`.slice(0, 300));
      if (!allowed) fail(`The notes on ${label} cannot be read without your word for it, so the run was not started.`);
    }
  }
  let permit: string | undefined;
  if (panes.length > 0) {
    const given = (await lume.services.call(AGENTS, "permit", {
      panes,
      reason: `Run the pipeline "${pipeline.name}": tell each agent its step and pass the notes between them.`.slice(0, 300),
      minutes: PERMIT_MINUTES,
    })) as { permit: string | null };
    if (given.permit !== null) permit = given.permit;
  }
  const run = newRun(pipeline, newId("run"), Date.now(), permit);
  await inTurn(() => setRun(run));
  lookSoon();
  return run;
}

/** A run that hands one agent's work to another: the first goes on as it is, and is asked for its note when ready. */
function handOffPipeline(asked: HandOff): Pipeline {
  const from = sessionIn(asked.from);
  if (!from) fail("No agent is running in that pane.");
  const to = asked.to.kind === "pane" ? sessionIn(asked.to.pane) : undefined;
  if (asked.to.kind === "pane" && !to) fail("No agent is running in the pane to hand it to.");
  if (asked.to.kind === "pane" && asked.to.pane === asked.from) fail("Hand it to another agent than the one it is from.");
  const second = to ? `${to.label} (${to.place?.label ?? "This PC"})` : asked.to.kind === "start" ? asked.to.label : "agent";
  const first = `${from.label} (${from.place?.label ?? "This PC"})`;
  return {
    id: newId("handoff"),
    name: `${first} to ${second}`.slice(0, 80),
    steps: [
      { id: "from", name: first, target: { kind: "pane", pane: asked.from }, after: [], gate: "auto", include: {}, adopt: true },
      {
        id: "to",
        name: second,
        target: asked.to,
        after: ["from"],
        gate: asked.gate === "auto" ? "auto" : "review",
        include: { comments: true, ...(asked.session ? { session: true } : {}) },
        ...(asked.task?.trim() ? { task: asked.task.trim() } : {}),
        ...(asked.comment?.trim() ? { comment: asked.comment.trim() } : {}),
      },
    ],
  };
}

/** Changes a run as the developer asks, and looks at once at what follows. */
async function act(id: unknown, change: (run: Run) => Run): Promise<null> {
  if (typeof id !== "string") fail("Which run is not said.");
  await load();
  if (!runOf(id)) fail("There is no such run.");
  await update(id, change);
  lookSoon();
  return null;
}

async function stopRun(id: unknown): Promise<null> {
  if (typeof id !== "string") fail("Which run is not said.");
  await load();
  const before = runOf(id);
  await act(id, (run) => stop(run, Date.now()));
  if (before?.state === "running") await carryOut(id, { type: "ended", state: "stopped" });
  return null;
}

type Args = Record<string, unknown>;
const record = (args: unknown): Args => (typeof args === "object" && args !== null ? (args as Args) : {});
const text = (value: unknown): string => (typeof value === "string" ? value : "");

lume.views.handle(CALLS.state, () => shown() as unknown as never);

lume.views.handle(CALLS.save, async (args) => {
  await load();
  const pipeline = record(args)["pipeline"] as Pipeline | undefined;
  if (!pipeline || typeof pipeline.id !== "string" || !Array.isArray(pipeline.steps)) fail("That is not a pipeline.");
  const problem = problemOf(pipeline);
  if (problem !== null) fail(problem);
  pipelines = pipelines.some((one) => one.id === pipeline.id)
    ? pipelines.map((one) => (one.id === pipeline.id ? pipeline : one))
    : [...pipelines, pipeline];
  await lume.kv.set(PIPELINES_KEY, pipelines as never);
  await told();
  return null;
});

lume.views.handle(CALLS.remove, async (args) => {
  await load();
  const id = record(args)["id"];
  pipelines = pipelines.filter((one) => one.id !== id);
  await lume.kv.set(PIPELINES_KEY, pipelines as never);
  await told();
  return null;
});

lume.views.handle(CALLS.run, async (args) => {
  await load();
  const pipeline = pipelines.find((one) => one.id === record(args)["id"]);
  if (!pipeline) fail("There is no such pipeline.");
  return { run: (await start(pipeline)).id };
});

lume.views.handle(CALLS.handOff, async (args) => {
  await load();
  await readSessions();
  ask = undefined;
  return { run: (await start(handOffPipeline(args as unknown as HandOff))).id };
});

lume.views.handle(CALLS.deliver, (args) => {
  const asked = record(args);
  const edited = record(asked["edited"]) as Record<string, string>;
  return act(asked["run"], (run) => deliver(run, text(asked["step"]), edited, text(asked["said"])));
});
lume.views.handle(CALLS.skip, (args) => act(record(args)["run"], (run) => skip(run, text(record(args)["step"]))));
lume.views.handle(CALLS.retry, (args) => act(record(args)["run"], (run) => retry(run, text(record(args)["step"]))));
lume.views.handle(CALLS.finish, (args) =>
  act(record(args)["run"], (run) => finish(run, text(record(args)["step"]), text(record(args)["note"]))),
);
lume.views.handle(CALLS.stop, (args) => stopRun(record(args)["run"]));

lume.views.handle(CALLS.forget, async (args) => {
  await load();
  const id = record(args)["run"];
  await inTurn(async () => {
    runs = runs.filter((run) => run.id !== id || run.state === "running");
    await keepRuns();
    await told();
  });
  return null;
});

lume.views.handle(CALLS.show, async (args) => {
  const pane = record(args)["pane"];
  if (typeof pane === "string") await lume.layout.apply({ type: "focus", target: { type: "pane", pane } }).catch(() => {});
  return null;
});

async function showPanel(): Promise<void> {
  await lume.commands.execute("lume.panel.show", { panel: `${lume.self.id}.side` }).catch(() => undefined);
}

lume.commands.register("open", () => showPanel());

// From a pane's menu: the panel opens with that pane's agent as the one to hand on from.
lume.commands.register("hand-off", async (args) => {
  await load();
  await readSessions();
  const named = record(args)["pane"];
  const from = sessionIn(typeof named === "string" ? named : (await lume.panes.focused().catch(() => null))?.pane);
  if (!from) {
    await lume.ui.toast("No coding agent is running in this pane.", "warning").catch(() => {});
    return;
  }
  ask = { from: from.pane, nonce: Date.now() };
  await showPanel();
  await told();
});

// ---------------------------------------------------------------------------------
// The command line: `lume pipeline …`
// ---------------------------------------------------------------------------------

const USAGE = [
  "usage: lume pipeline list",
  "       lume pipeline status",
  "       lume pipeline run <name>",
  "       lume pipeline deliver <run> <step>",
  "       lume pipeline stop <run>",
].join("\n");

function statusLines(): string {
  if (runs.length === 0) return "No runs.\n";
  return runs
    .map((run) => {
      const steps = run.steps
        .map((step) => {
          const name = stepOf(run.pipeline, step.id)?.name ?? step.id;
          return `  ${step.id}  ${name}: ${wordsOf(step)}${step.message ? ` (${step.message})` : ""}`;
        })
        .join("\n");
      return `${run.id}  ${run.pipeline.name}: ${run.state}\n${steps}`;
    })
    .join("\n")
    .concat("\n");
}

async function verb(args: unknown): Promise<{ out?: string; err?: string; code: number }> {
  await load();
  const given = record(args)["argv"];
  const argv = (Array.isArray(given) ? given : []).filter((word): word is string => typeof word === "string");
  const [what, first, second] = argv;
  try {
    switch (what) {
      case "list":
        return {
          out: pipelines.length === 0 ? "No pipelines.\n" : `${pipelines.map((one) => `${one.name}  (${one.steps.length} steps)`).join("\n")}\n`,
          code: 0,
        };
      case "status":
        return { out: statusLines(), code: 0 };
      case "run": {
        const pipeline = pipelines.find((one) => one.name === first || one.id === first);
        if (!pipeline) return { err: `lume pipeline: there is no pipeline "${first ?? ""}"\n`, code: 2 };
        return { out: `${(await start(pipeline)).id}\n`, code: 0 };
      }
      case "deliver":
        await act(first, (run) => deliver(run, second ?? "", {}, ""));
        return { out: "", code: 0 };
      case "stop":
        await stopRun(first);
        return { out: "", code: 0 };
      default:
        return what === undefined || what === "--help" || what === "-h" ? { out: `${USAGE}\n`, code: 0 } : { err: `${USAGE}\n`, code: 2 };
    }
  } catch (error) {
    return { err: `lume pipeline: ${messageOf(error)}\n`, code: 1 };
  }
}

lume.commands.register("cli-pipeline", async (args) => (await verb(args)) as never);

// The agents changed: a run under way is looked at at once, and the views draw anew.
lume.services.onEvent(AGENTS, "sessions", () => {
  void look()
    .then(() => (runs.some((run) => run.state === "running") ? undefined : told()))
    .catch((error: unknown) => lume.log.warn(messageOf(error)));
});

// What was under way when the code last stopped goes on.
void load()
  .then(() => told())
  .then(() => look())
  .catch((error: unknown) => lume.log.warn(messageOf(error)));
