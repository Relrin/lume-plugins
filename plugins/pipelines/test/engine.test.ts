// How a run moves on: which steps begin when, what is waited for, and what is asked
// of the developer. The engine reaches nothing, so each test gives it what is known
// of the agents and reads what it says is to be done.
import { describe, expect, it } from "vitest";

import {
  begun,
  columnsOf,
  deliver,
  type Effect,
  finish,
  GRACE_MS,
  newRun,
  notesWanted,
  notSent,
  nudged,
  problemOf,
  retry,
  runStep,
  skip,
  stop,
  tick,
  waitingCount,
} from "../src/host/engine.ts";
import { NOTE_MAX, NUDGES_MAX, type Pipeline, type Run, type Step } from "../src/shared.ts";

function step(id: string, after: string[] = [], more: Partial<Step> = {}): Step {
  return { id, name: id.toUpperCase(), target: { kind: "pane", pane: `pane-${id}` }, after, gate: "auto", include: {}, ...more };
}

function pipeline(...steps: Step[]): Pipeline {
  return { id: "p", name: "Backend, then client", steps };
}

const agents = (states: Record<string, string>) => new Map(Object.entries(states));
const notes = (found: Record<string, string | null>) => new Map(Object.entries(found));
const types = (effects: readonly Effect[]) => effects.map((effect) => ("step" in effect ? `${effect.type}:${effect.step}` : `${effect.type}:${effect.state}`));
const stateOf = (run: Run, id: string) => runStep(run, id)?.state;

/** Moves a run on with nothing new known of its notes. */
function look(run: Run, states: Record<string, string>, found: Record<string, string | null> = {}, now = 1000) {
  return tick(run, { now, agents: agents(states), notes: notes(found) });
}

/** A run whose first step was told its work and seen at it. */
function working(of: Pipeline): Run {
  const started = look(newRun(of, "run", 0), { "pane-a": "idle" }).run;
  const told = begun(started, "a", "pane-a", 0);
  return look(told, { "pane-a": "work" }).run;
}

describe("a sequence", () => {
  const two = pipeline(step("a"), step("b", ["a"]));

  it("begins with the steps that wait for nothing", () => {
    const moved = look(newRun(two, "run", 0), { "pane-a": "idle", "pane-b": "idle" });
    expect(types(moved.effects)).toEqual(["begin:a"]);
    expect(stateOf(moved.run, "a")).toBe("starting");
    expect(stateOf(moved.run, "b")).toBe("waiting");
  });

  it("does not take a step as done while its agent still works, note or no note", () => {
    const run = working(two);
    expect(notesWanted(run, agents({ "pane-a": "work" }))).toEqual([]);
    const moved = look(run, { "pane-a": "work" }, { a: "# done" });
    expect(stateOf(moved.run, "a")).toBe("running");
    expect(moved.effects).toEqual([]);
  });

  it("hands the next step on when the agent has stopped and its note is written", () => {
    const run = working(two);
    expect(notesWanted(run, agents({ "pane-a": "done" }))).toEqual(["a"]);
    const moved = look(run, { "pane-a": "done", "pane-b": "idle" }, { a: "## What changed\nThe API." });
    expect(stateOf(moved.run, "a")).toBe("done");
    expect(runStep(moved.run, "a")?.note).toContain("The API.");
    expect(types(moved.effects)).toEqual(["begin:b"]);
  });

  it("ends when its last step is done", () => {
    let run = look(working(two), { "pane-a": "done", "pane-b": "idle" }, { a: "note" }).run;
    run = begun(run, "b", "pane-b", 2000);
    run = look(run, { "pane-a": "done", "pane-b": "work" }, {}, 3000).run;
    const moved = look(run, { "pane-a": "done", "pane-b": "idle" }, { b: "note" }, 4000);
    expect(moved.run.state).toBe("done");
    expect(moved.run.ended).toBe(4000);
    expect(types(moved.effects)).toEqual(["ended:done"]);
  });

  it("keeps no more of a note than a note may hold", () => {
    const moved = look(working(two), { "pane-a": "idle" }, { a: "x".repeat(NOTE_MAX + 500) });
    expect(runStep(moved.run, "a")?.note).toHaveLength(NOTE_MAX);
  });
});

describe("steps side by side", () => {
  const fan = pipeline(step("a"), step("b", ["a"]), step("c", ["a"]), step("d", ["b", "c"]));

  it("begins every step that waited for the same one at once", () => {
    const moved = look(working(fan), { "pane-a": "idle", "pane-b": "idle", "pane-c": "idle" }, { a: "note" });
    expect(types(moved.effects)).toEqual(["begin:b", "begin:c"]);
  });

  it("begins a step that waits for several only when all of them are done", () => {
    let run = look(working(fan), { "pane-a": "idle" }, { a: "note" }).run;
    run = begun(begun(run, "b", "pane-b", 0), "c", "pane-c", 0);
    const states = { "pane-a": "idle", "pane-b": "work", "pane-c": "work", "pane-d": "idle" };
    run = look(run, states).run;
    const one = look(run, { ...states, "pane-b": "done" }, { b: "note" });
    expect(stateOf(one.run, "d")).toBe("waiting");
    const both = look(one.run, { ...states, "pane-b": "done", "pane-c": "done" }, { c: "note" });
    expect(types(both.effects)).toEqual(["begin:d"]);
  });

  it("is drawn with them stacked in one column", () => {
    expect(columnsOf(fan).map((column) => column.map((one) => one.id))).toEqual([["a"], ["b", "c"], ["d"]]);
  });
});

describe("a handoff the developer reviews", () => {
  const gated = pipeline(step("a"), step("b", ["a"], { gate: "review" }));
  const atReview = () => look(working(gated), { "pane-a": "idle", "pane-b": "idle" }, { a: "the note" });

  it("waits for them and says so, and tells the next agent nothing", () => {
    const moved = atReview();
    expect(stateOf(moved.run, "b")).toBe("review");
    expect(types(moved.effects)).toEqual(["review:b"]);
    expect(waitingCount([moved.run])).toBe(1);
    expect(look(moved.run, { "pane-a": "idle", "pane-b": "idle" }).effects).toEqual([]);
  });

  it("is passed on with the note as they changed it and what they wrote", () => {
    const delivered = deliver(atReview().run, "b", { a: "the note, corrected" }, "  Mind the cache.  ");
    expect(runStep(delivered, "b")?.edited).toEqual({ a: "the note, corrected" });
    expect(runStep(delivered, "b")?.said).toBe("Mind the cache.");
    expect(types(look(delivered, { "pane-a": "idle", "pane-b": "idle" }).effects)).toEqual(["begin:b"]);
  });

  it("is held back while the agent it goes to is busy or waits on a question", () => {
    const delivered = deliver(atReview().run, "b", {}, "");
    expect(look(delivered, { "pane-a": "idle", "pane-b": "work" }).effects).toEqual([]);
    expect(look(delivered, { "pane-a": "idle", "pane-b": "wait" }).effects).toEqual([]);
    expect(types(look(delivered, { "pane-a": "idle", "pane-b": "done" }).effects)).toEqual(["begin:b"]);
  });

  it("can be skipped, which ends a run with nothing left to do", () => {
    const moved = look(skip(atReview().run, "b"), { "pane-a": "idle", "pane-b": "idle" });
    expect(stateOf(moved.run, "b")).toBe("skipped");
    expect(moved.run.state).toBe("done");
  });

  it("is not reviewed where nothing came before it: a first step just begins", () => {
    const first = pipeline(step("a", [], { gate: "review" }));
    expect(types(look(newRun(first, "run", 0), { "pane-a": "idle" }).effects)).toEqual(["begin:a"]);
  });
});

describe("an agent that stops without its note", () => {
  const two = pipeline(step("a"), step("b", ["a"]));

  it("is given a moment after it was told before it is asked", () => {
    const told = begun(look(newRun(two, "run", 0), { "pane-a": "idle" }).run, "a", "pane-a", 1000);
    expect(look(told, { "pane-a": "idle" }, { a: null }, 1000 + GRACE_MS - 1).effects).toEqual([]);
    expect(types(look(told, { "pane-a": "idle" }, { a: null }, 1000 + GRACE_MS).effects)).toEqual(["nudge:a"]);
  });

  it("is asked for it, and no more often than is allowed", () => {
    let run = working(two);
    for (let asked = 0; asked < NUDGES_MAX; asked += 1) {
      const moved = look(run, { "pane-a": "idle" }, { a: null }, 100_000 * (asked + 1));
      expect(types(moved.effects)).toEqual(["nudge:a"]);
      // It works on the note, and stops again without one.
      run = look(nudged(moved.run, "a"), { "pane-a": "work" }).run;
    }
    const last = look(run, { "pane-a": "idle" }, { a: null }, 900_000);
    expect(last.effects).toEqual([]);
    expect(runStep(last.run, "a")?.needs).toBe("note");
    expect(waitingCount([last.run])).toBe(1);
  });

  it("is not asked again while the asking is still on its way", () => {
    const asked = look(working(two), { "pane-a": "idle" }, { a: null }, 100_000).run;
    expect(notesWanted(asked, agents({ "pane-a": "idle" }))).toEqual([]);
    expect(look(asked, { "pane-a": "idle" }, { a: null }, 200_000).effects).toEqual([]);
  });

  it("can be asked again by the developer, or have its note written by them", () => {
    let run = working(two);
    for (let asked = 0; asked <= NUDGES_MAX; asked += 1) {
      run = nudged(look(run, { "pane-a": "idle" }, { a: null }, 100_000 * (asked + 1)).run, "a");
      run = { ...run, steps: run.steps.map((one) => ({ ...one, worked: true })) };
    }
    expect(runStep(run, "a")?.needs).toBe("note");
    expect(types(look(retry(run, "a"), { "pane-a": "idle" }, { a: null }, 900_000).effects)).toEqual(["nudge:a"]);
    const done = look(finish(run, "a", "Wrote it myself."), { "pane-a": "idle", "pane-b": "idle" });
    expect(runStep(done.run, "a")?.note).toBe("Wrote it myself.");
    expect(types(done.effects)).toEqual(["begin:b"]);
  });
});

describe("an agent that needs the developer", () => {
  const two = pipeline(step("a"), step("b", ["a"]));

  it("is never taken as done while it waits for an answer", () => {
    const moved = look(working(two), { "pane-a": "wait" }, { a: "a note written early" });
    expect(stateOf(moved.run, "a")).toBe("running");
    expect(runStep(moved.run, "a")?.needs).toBe("answer");
    expect(notesWanted(moved.run, agents({ "pane-a": "wait" }))).toEqual([]);
  });

  it("goes on by itself once it is answered", () => {
    const waiting = look(working(two), { "pane-a": "wait" }).run;
    const again = look(waiting, { "pane-a": "work" }).run;
    expect(runStep(again, "a")?.needs).toBeUndefined();
  });
});

describe("what goes wrong", () => {
  const two = pipeline(step("a"), step("b", ["a"]));

  it("fails a step whose agent is gone, and with it the run", () => {
    const moved = look(working(two), {});
    expect(stateOf(moved.run, "a")).toBe("failed");
    expect(moved.run.state).toBe("failed");
    expect(stateOf(moved.run, "b")).toBe("waiting");
  });

  it("tries a step again that could not be told because its agent was busy", () => {
    const started = look(newRun(two, "run", 0), { "pane-a": "idle" }).run;
    const held = notSent(started, "a", true, "The agent is at work.");
    expect(stateOf(held, "a")).toBe("starting");
    expect(look(held, { "pane-a": "work" }).effects).toEqual([]);
    expect(types(look(held, { "pane-a": "idle" }).effects)).toEqual(["begin:a"]);
  });

  it("fails a step that could not be told for any other reason, and lets it be tried again", () => {
    const started = look(newRun(two, "run", 0), { "pane-a": "idle" }).run;
    const failed = look(notSent(started, "a", false, "You did not let it be sent."), { "pane-a": "idle" }).run;
    expect(failed.state).toBe("failed");
    const again = retry(failed, "a");
    expect(again.state).toBe("running");
    expect(again.ended).toBeUndefined();
    expect(types(look(again, { "pane-a": "idle" }).effects)).toEqual(["begin:a"]);
  });

  it("does nothing more once it is stopped", () => {
    const stopped = stop(working(two), 5000);
    expect(stopped.state).toBe("stopped");
    expect(look(stopped, { "pane-a": "idle" }, { a: "note" })).toEqual({ run: stopped, effects: [] });
  });
});

describe("a run picked up again after the plugin's code was stopped", () => {
  it("goes on from what was kept, as if nothing had happened", () => {
    const two = pipeline(step("a"), step("b", ["a"]));
    const kept = JSON.parse(JSON.stringify(working(two))) as Run;
    const moved = look(kept, { "pane-a": "done", "pane-b": "idle" }, { a: "note" });
    expect(types(moved.effects)).toEqual(["begin:b"]);
  });
});

describe("handing on work that is already under way", () => {
  const adopt = pipeline(step("a", [], { adopt: true }), step("b", ["a"], { gate: "review" }));

  it("says nothing to the first agent until it is ready, then asks for its note", () => {
    const started = look(newRun(adopt, "run", 0), { "pane-a": "work", "pane-b": "idle" });
    expect(started.effects).toEqual([]);
    expect(stateOf(started.run, "a")).toBe("running");
    const ready = look(started.run, { "pane-a": "done", "pane-b": "idle" }, { a: null }, 50);
    expect(types(ready.effects)).toEqual(["nudge:a"]);
  });
});

describe("a pipeline that cannot be run", () => {
  it.each<[string, Pipeline]>([
    ["has no name", { id: "p", name: " ", steps: [step("a")] }],
    ["has no steps", { id: "p", name: "x", steps: [] }],
    ["waits on itself", pipeline(step("a", ["a"]))],
    ["waits in a circle", pipeline(step("a", ["b"]), step("b", ["a"]))],
    ["waits on a step that is not there", pipeline(step("a"), step("b", ["z"]))],
    ["has two steps of one id", pipeline(step("a"), step("a"))],
    [
      "has one agent in two steps that could run at once",
      pipeline(step("a"), step("b", ["a"]), step("c", ["a"], { target: { kind: "pane", pane: "pane-b" } })),
    ],
  ])("is refused when it %s", (_why, refused) => {
    expect(problemOf(refused)).not.toBeNull();
  });

  it("is accepted when one agent has two steps, one after the other", () => {
    expect(problemOf(pipeline(step("a"), step("b", ["a"]), step("c", ["b"], { target: { kind: "pane", pane: "pane-a" } })))).toBeNull();
  });
});
