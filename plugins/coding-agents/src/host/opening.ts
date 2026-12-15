/**
 * Opening an agent's session for a conversation: going on with the one it had where the
 * agent can, a new one otherwise, and signing in on the way where the agent asks for it.
 * It is given the agent to ask and the conversation to fill, and calls nothing else.
 */

import { type AcpClient, AUTH_REQUIRED, type AuthMethod, type SessionSetup } from "./acp.ts";
import type { Conversation } from "./conversation.ts";
import { RpcFailure } from "./rpc.ts";
import { byAgent } from "./signin.ts";

export interface Wanted {
  cwd: string;
  /** The agent's name for the conversation, if it had one. */
  session?: string;
  /** The conversation comes from the agent's terminal, where it may have gone on. */
  fromTerminal: boolean;
  /**
   * When the agent's program started in that terminal, in milliseconds since the epoch,
   * where it is known. Without a session, the agent's latest conversation in the folder
   * is taken for the terminal's only if it went on since then: one that is older is
   * another terminal's, and the terminal's own had nothing said in it yet.
   */
  terminalStarted?: number;
  /** The agent's name, for what is said about it. */
  label: string;
  /** The way to sign in the user picked, where the agent names several. */
  signInWith?: string;
}

export interface OpenHost {
  conv: Conversation;
  /** The session whose updates are the conversation's, as soon as it is known. */
  session(id: string | undefined): void;
  now(): number;
  /** Whether the conversation still waits on this: false once it was started again. */
  live(): boolean;
}

export type Opened =
  | {
      kind: "ready";
      session: string;
      setup: SessionSetup;
      how: "resume" | "load" | "new";
      /** Something the user should know of how it was opened. */
      note?: string;
    }
  | {
      kind: "sign-in";
      methods: AuthMethod[];
      /** Why signing in the agent's way did not work, if it was tried. */
      failed?: string;
    };

class SignIn extends Error {
  constructor(
    readonly methods: AuthMethod[],
    readonly failed?: string,
  ) {
    super("the agent wants the user to sign in");
  }
}

/** How far the agent's clock may be from this one's, in milliseconds. */
const CLOCK_SLACK_MS = 2_000;

/** Whether a conversation the agent last changed at `updated` went on since `started`. */
export function wentOnSince(updated: string | null | undefined, started: number): boolean {
  const at = typeof updated === "string" ? Date.parse(updated) : Number.NaN;
  return Number.isFinite(at) && at >= started - CLOCK_SLACK_MS;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function openSession(client: AcpClient, want: Wanted, host: OpenHost): Promise<Opened> {
  const { cwd } = want;
  const wantsSignIn = (error: unknown) =>
    error instanceof RpcFailure && error.code === AUTH_REQUIRED && !client.rpc.ended;
  let signedIn = false;

  /** Asks the agent, signing in first if that is what it wants and it can be done unasked. */
  const ask = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      if (!wantsSignIn(error)) throw error;
      const methods = client.authMethods;
      if (signedIn) throw new SignIn(methods, "The agent still asks to sign in.");
      const own = methods.filter(byAgent);
      const method = own.find((one) => one.id === want.signInWith) ?? (own.length === 1 ? own[0] : undefined);
      if (!method) throw new SignIn(methods);
      signedIn = true;
      try {
        await client.authenticate(method.id);
      } catch (failure) {
        throw new SignIn(methods, messageOf(failure));
      }
      try {
        return await call();
      } catch (again) {
        if (wantsSignIn(again)) throw new SignIn(methods, "The agent still asks to sign in.");
        throw again;
      }
    }
  };

  try {
    const had = host.conv.blocks.length > 0;
    let setup: SessionSetup | null = null;
    let how: "resume" | "load" | "new" = "new";
    let note: string | undefined;
    let session = want.session;

    if (!session && want.fromTerminal && client.canList && client.canLoad) {
      const latest = (await ask(() => client.listSessions(cwd))).sessions[0];
      if (want.terminalStarted === undefined) {
        session = latest?.sessionId;
        if (!session) note = "No earlier conversation of this agent was found in this folder, so this one is new.";
      } else if (latest && wentOnSince(latest.updatedAt, want.terminalStarted)) {
        session = latest.sessionId;
      }
    } else if (!session && want.fromTerminal) {
      note = `${want.label} cannot hand a conversation over from its terminal, so this one is new.`;
    }

    // What Lume kept is the conversation as it stands, unless it went on in a terminal:
    // then the agent gives it again, where it can.
    const resumeFirst = had && !want.fromTerminal;
    let failed = "";

    const resume = async (id: string): Promise<SessionSetup | null> => {
      host.session(id);
      try {
        return await ask(() => client.resumeSession(id, cwd));
      } catch (error) {
        if (!host.live()) throw error;
        // Signing in stands in the way, not the conversation: it is asked for again after.
        host.session(error instanceof SignIn ? want.session : undefined);
        if (error instanceof SignIn) throw error;
        failed = messageOf(error);
        return null;
      }
    };

    const load = async (id: string): Promise<SessionSetup | null> => {
      // The agent gives the conversation again from its start, in place of the copy.
      host.session(id);
      const copy = host.conv.blocks.slice();
      host.conv.reset();
      host.conv.givenAgain = true;
      try {
        const given = await ask(() => client.loadSession(id, cwd));
        if (host.live()) host.conv.endTurn(host.now(), false);
        return given;
      } catch (error) {
        if (!host.live()) throw error;
        host.session(error instanceof SignIn ? want.session : undefined);
        // The agent did not give it again: what Lume kept of it is shown still.
        host.conv.restore(copy);
        if (error instanceof SignIn) throw error;
        failed = messageOf(error);
        return null;
      } finally {
        host.conv.givenAgain = false;
      }
    };

    if (session) {
      if (resumeFirst && client.canResume) {
        setup = await resume(session);
        if (setup) how = "resume";
      }
      if (setup === null && client.canLoad) {
        setup = await load(session);
        if (setup) how = "load";
      }
      if (setup === null && !resumeFirst && client.canResume) {
        setup = await resume(session);
        if (setup) how = "resume";
      }
      if (setup !== null && how === "resume" && !had) {
        note = `${want.label} goes on with the conversation, but cannot give what was said in it before.`;
      }
      if (setup === null) {
        if (failed !== "" && want.fromTerminal && !had) {
          // A terminal that was begun under an id of its own has nothing kept until something is said.
          note = `${want.label} did not give the terminal's conversation (${failed}), so this one is new. Nothing may have been said in it yet.`;
        } else if (failed !== "") {
          note = `The earlier conversation could not be opened again (${failed}), so this one is new.`;
        } else if (had) {
          note = `${want.label} cannot go on with an earlier conversation. What is shown above is Lume's copy; the agent starts from here.`;
        }
      }
    }

    if (setup === null) {
      const made = await ask(() => client.newSession(cwd));
      if (typeof made.sessionId !== "string") throw new Error("the agent opened no session");
      session = made.sessionId;
      host.session(session);
      setup = made;
      how = "new";
    }
    return { kind: "ready", session: session as string, setup, how, ...(note !== undefined ? { note } : {}) };
  } catch (error) {
    if (error instanceof SignIn) {
      return { kind: "sign-in", methods: error.methods, ...(error.failed !== undefined ? { failed: error.failed } : {}) };
    }
    throw error;
  }
}
