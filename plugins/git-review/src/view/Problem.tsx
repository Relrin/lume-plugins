/**
 * What a view says when there is no repository to show, or when a machine a terminal is
 * on could not be looked at: why, and the button that helps where one can. Allowing a
 * machine and signing in to one are only ever asked for here, on the user's press.
 */

import { CALLS, FAILURES, type Snapshot } from "../shared.ts";
import { useReview } from "./store.tsx";

/** The button that does something about a machine's failure, where there is one. */
function MachineButton({
  code,
  machine,
  label,
  small = false,
}: {
  code: string;
  machine: string;
  label: string;
  small?: boolean;
}) {
  const { run } = useReview();
  const className = small ? "rv-btn rv-xs rv-btn-acc" : "rv-btn rv-pri";
  if (code === FAILURES.notAllowed) {
    return (
      <button
        type="button"
        className={className}
        onClick={() => run(CALLS.allowMachine, { machine }, `Allowed on ${label}`)}
      >
        Allow on {label}
      </button>
    );
  }
  if (code === FAILURES.signIn) {
    return (
      <button
        type="button"
        className={className}
        onClick={() => run(CALLS.signIn, { machine }, `Signed in to ${label}`)}
      >
        Sign in to {label}
      </button>
    );
  }
  return null;
}

/** The whole view, when there is no repository: why, and what can be done. */
export function NoRepository({ snapshot }: { snapshot: Snapshot }) {
  const { run } = useReview();
  const problem = snapshot.problem;
  return (
    <main className="rv-pane">
      <div className="rv-allclear">
        {problem?.message ?? "No folder here is in a git repository."}
        <div className="rv-allclear-actions">
          {problem?.machine !== undefined && (
            <MachineButton
              code={problem.code}
              machine={problem.machine}
              label={problem.label ?? problem.machine}
            />
          )}
          <button type="button" className="rv-btn" onClick={() => run(CALLS.refresh)}>
            Look again
          </button>
        </div>
      </div>
    </main>
  );
}

/**
 * A line for each other machine where repositories could not be looked for, shown
 * above a repository that is: a terminal there may be in one of its own.
 */
export function BlockedLines({ snapshot }: { snapshot: Snapshot }) {
  const machine = snapshot.repository?.machine;
  const shown = snapshot.blocked.filter((one) => one.machine !== machine);
  if (shown.length === 0) return null;
  return (
    <div className="rv-blocked">
      {shown.map((one) => (
        <div key={one.machine} className="rv-blocked-line" role="status">
          <span className="rv-blocked-text">{one.message}</span>
          <MachineButton code={one.code} machine={one.machine} label={one.label} small />
        </div>
      ))}
    </div>
  );
}
