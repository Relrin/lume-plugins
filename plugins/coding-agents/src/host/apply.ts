/**
 * Setting a running agent to what a profile names: its mode, its effort and its model,
 * each where the agent offers it. A chat does this as its session begins, and so does a
 * run that has no view; both do it here, so that they do it alike.
 */

import { type AgentDef, ERRORS, type Profile } from "../shared.ts";
import type { AcpClient } from "./acp.ts";
import type { Conversation } from "./conversation.ts";
import { chatSettings, type Skipped } from "./launch.ts";

export type Setting = "mode" | "model" | "effort";

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Sets one of the three on the agent, the way the agent has it set, and keeps what the
 * conversation says is in force in step.
 */
export async function setOne(
  client: AcpClient,
  session: string,
  conv: Conversation,
  what: Setting,
  value: string,
): Promise<void> {
  const source = conv.sources[what];
  try {
    if (source !== undefined) {
      const options = await client.setConfig(session, source, value);
      if (options) conv.config(options);
    } else if (what === "mode") {
      await client.setMode(session, value);
    } else if (what === "model") {
      await client.setModel(session, value);
    } else {
      throw new lume.LumeError(ERRORS.unknown, "This agent has no such choice.");
    }
  } catch (error) {
    if (error instanceof lume.LumeError) throw error;
    throw new lume.LumeError(ERRORS.protocol, `The agent did not take that: ${messageOf(error)}`);
  }
  conv.offer[what] = value;
  conv.offerChanged = true;
}

export interface Applying {
  readonly agent: AgentDef;
  readonly profile: Profile;
  readonly client: AcpClient;
  readonly session: string;
  /** The conversation that holds what the agent offers, as its session said. */
  readonly conv: Conversation;
  /** What was left out of the profile as the program was started. */
  readonly before: readonly Skipped[];
  /** Whether this is still wanted: false once the agent was started again or stopped. */
  live(): boolean;
}

/**
 * Sets what a profile names on the agent. Gives what was left out, with why, or null
 * where it was no longer wanted by the time it was done.
 */
export async function applyProfile(a: Applying): Promise<Skipped[] | null> {
  const offer = a.conv.offer;
  const wanted = chatSettings(a.agent, a.profile, {
    models: offer.models.map((one) => one.id),
    modes: offer.modes.map((one) => one.id),
    efforts: offer.efforts.map((one) => one.id),
  });
  const skipped: Skipped[] = [...a.before, ...wanted.skipped];
  // The model goes last: an agent may change it itself when its mode or effort is set
  // to something the model that was chosen does not have.
  const order = ["mode", "effort", "model"] as const;
  const failed = new Set<string>();
  for (const what of order) {
    const value = wanted[what];
    if (value === undefined || a.conv.offer[what] === value) continue;
    try {
      await setOne(a.client, a.session, a.conv, what, value);
    } catch (error) {
      if (!a.live()) return null;
      failed.add(what);
      skipped.push({ part: what, value, why: `the agent did not take it (${messageOf(error)})` });
    }
    if (!a.live()) return null;
  }
  // What the agent changed back as something else was set is said too.
  for (const what of order) {
    const value = wanted[what];
    const now = a.conv.offer[what];
    if (value !== undefined && now !== value && !failed.has(what)) {
      skipped.push({ part: what, value, why: `the agent uses ${now ?? "its own"} with the rest of these settings` });
    }
  }
  return skipped;
}
