/**
 * Performance metrics: meters of this machine in Lume's status bar or top bar.
 *
 * Lume reads the machine once a second while one of the meters is on screen, and
 * gives this code each reading; the meters show the average over the time the
 * settings choose, with a card of details for whoever rests the pointer on them.
 * Which meters are on screen the settings say, and Lume follows them itself.
 */

import type { Json, MetricKind, MetricsSample, StatusValue } from "@lume/plugin-api";

import { bytes, percent, rate, usedOfTotal } from "./format.ts";

/** The meters, by the names of their status items, and what each reads. */
const METERS: readonly MetricKind[] = ["cpu", "memory", "gpu", "network"];

/** How many readings each meter keeps for its line and its card. */
const HISTORY = 30;

/** The settings, as this code reads them. */
interface Settings {
  readonly shown: readonly MetricKind[];
  /** How many readings each value shown is the average of. */
  readonly every: number;
}

function read(raw: Record<string, Json>): Settings {
  const every = typeof raw["rate"] === "number" && raw["rate"] > 0 ? raw["rate"] : 2;
  return {
    shown: METERS.filter((meter) => raw[meter] !== false),
    every: Math.round(every),
  };
}

/** The readings since the meters last changed, and the latest of each kind for the lines. */
const pending: MetricsSample[] = [];
const history: Record<MetricKind, number[]> = { cpu: [], memory: [], gpu: [], network: [] };
let settings: Settings = { shown: METERS, every: 2 };
let subscription: { dispose(): void } | null = null;

function remember(kind: MetricKind, value: number): number[] {
  const line = history[kind];
  line.push(value);
  while (line.length > HISTORY) line.shift();
  return [...line];
}

function average(values: readonly number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** The status values of the meters for the readings since they last changed. */
function values(readings: readonly MetricsSample[]): Partial<Record<MetricKind, StatusValue>> {
  const shown: Partial<Record<MetricKind, StatusValue>> = {};
  const cpus = readings.flatMap((sample) => (sample.cpu === undefined ? [] : [sample.cpu]));
  if (cpus.length > 0) {
    const cpu = average(cpus);
    const line = remember("cpu", cpu);
    shown.cpu = {
      value: cpu,
      text: percent(cpu),
      color: "color.accent",
      card: [
        { label: "Now", value: percent(cpu), points: line },
        { label: "Highest lately", value: percent(Math.max(...line)) },
      ],
    };
  }
  const latest = readings.at(-1);
  if (latest?.memory !== undefined) {
    const { used, total } = latest.memory;
    const share = total > 0 ? used / total : 0;
    shown.memory = {
      value: share,
      text: usedOfTotal(used, total),
      color: "color.status.info",
      card: [
        { label: "Used", value: bytes(used), points: remember("memory", share) },
        { label: "Free", value: bytes(Math.max(total - used, 0)) },
        { label: "Installed", value: bytes(total) },
      ],
    };
  }
  if (latest?.gpu !== undefined) {
    const busy = readings.flatMap((sample) =>
      sample.gpu?.state === "read" && sample.gpu.busy !== undefined ? [sample.gpu.busy] : [],
    );
    const memory = latest.gpu.memory;
    if (busy.length === 0) {
      shown.gpu = {
        value: 0,
        text: "n/a",
        tooltip: "The graphics card cannot be read on this machine",
        color: "color.tab.purple",
      };
    } else {
      const gpu = average(busy);
      const rows: { label: string; value: string; points?: number[] }[] = [
        { label: "Busiest engine", value: percent(gpu), points: remember("gpu", gpu) },
      ];
      if (memory !== undefined) {
        rows.push({
          label: "Its memory",
          value:
            memory.total === undefined
              ? bytes(memory.used)
              : usedOfTotal(memory.used, memory.total),
        });
      }
      shown.gpu = { value: gpu, text: percent(gpu), color: "color.tab.purple", card: rows };
    }
  }
  const rates = readings.flatMap((sample) => (sample.network ? [sample.network] : []));
  if (rates.length > 0) {
    const received = average(rates.map((one) => one.received));
    const sent = average(rates.map((one) => one.sent));
    const line = remember("network", received + sent);
    shown.network = {
      points: line,
      text: `↓ ${rate(received)}`,
      color: "color.tab.teal",
      card: [
        { label: "Down", value: rate(received), points: line },
        { label: "Up", value: rate(sent) },
      ],
    };
  }
  return shown;
}

function show(readings: readonly MetricsSample[]): void {
  const shown = values(readings);
  for (const meter of METERS) {
    const value = shown[meter];
    if (value !== undefined) {
      lume.status.set(meter, value).catch((error: unknown) => lume.log.warn(error));
    }
  }
}

function heard(sample: MetricsSample): void {
  pending.push(sample);
  if (pending.length < settings.every) return;
  show(pending.splice(0));
}

/** Asks for the readings the meters on screen need, for as long as they are on screen. */
function follow(next: Settings): void {
  settings = next;
  pending.length = 0;
  subscription?.dispose();
  subscription = null;
  if (next.shown.length === 0) return;
  subscription = lume.metrics.subscribe(next.shown, heard, { while: next.shown });
}

lume.commands.register("refresh", async () => {
  const sample = await lume.metrics.snapshot();
  if (sample !== null) show([sample]);
  return sample !== null;
});

lume.settings.onChange((raw) => follow(read(raw)));

lume.settings
  .get()
  .then((raw) => follow(read(raw as Record<string, Json>)))
  .catch((error: unknown) => lume.log.error("the settings could not be read", error));

lume.onDeactivate(() => subscription?.dispose());
