/** Choosing a step's agent: one that is open, or a new one opened when the step begins. */

import type { ReactNode } from "react";

import type { Target } from "../shared.ts";
import { usePanel } from "./App.tsx";
import { targetChoices, valueOf } from "./model.ts";

export function TargetSelect({
  id,
  value,
  onChange,
  except,
  kept,
}: {
  id: string;
  value: string;
  onChange: (value: string, target: Target) => void;
  /** A pane that cannot be chosen: the one the work comes from. */
  except?: string;
  /** What was chosen before, shown even where its agent is no longer open. */
  kept?: Target;
}): ReactNode {
  const { shown } = usePanel();
  const { open, fresh } = targetChoices(shown, except);
  const all = [...open, ...fresh];
  const gone = kept !== undefined && !all.some((one) => one.value === valueOf(kept));
  return (
    <select
      id={id}
      className="pl-select"
      value={value}
      onChange={(event) => {
        const chosen = all.find((one) => one.value === event.target.value);
        if (chosen) onChange(chosen.value, chosen.target);
      }}
    >
      <option value="" disabled>
        Choose an agent…
      </option>
      {gone && kept !== undefined ? (
        <option value={valueOf(kept)} disabled>
          {kept.kind === "pane" ? "An agent that is no longer open" : `New ${kept.label} · ${kept.machineLabel ?? "This PC"}`}
        </option>
      ) : null}
      {open.length > 0 ? (
        <optgroup label="Open agents">
          {open.map((one) => (
            <option key={one.value} value={one.value}>
              {one.label}
            </option>
          ))}
        </optgroup>
      ) : null}
      {fresh.length > 0 ? (
        <optgroup label="Start a new agent">
          {fresh.map((one) => (
            <option key={one.value} value={one.value}>
              {one.label}
            </option>
          ))}
        </optgroup>
      ) : null}
    </select>
  );
}
