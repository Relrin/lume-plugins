/**
 * Signing in to an agent: which of the ways an agent names can be offered, and what a
 * way that is done in a terminal may add to the program it runs. Nothing here calls
 * anything.
 */

import type { SignInMethod } from "../shared.ts";
import type { AuthMethod } from "./acp.ts";
import { commandLine } from "./agents.ts";

/**
 * Variables an agent's way of signing in is not let set: those that change which
 * program is found or what an interpreter loads as it starts, and where traffic goes
 * and which certificates are trusted.
 */
const UNSAFE: readonly RegExp[] = [
  /^PATH$/,
  /^PATHEXT$/,
  /^COMSPEC$/,
  /^LD_/,
  /^DYLD_/,
  /^NODE_OPTIONS$/,
  /^NODE_PATH$/,
  /^NODE_EXTRA_CA_CERTS$/,
  /^NODE_TLS_REJECT_UNAUTHORIZED$/,
  /^PYTHON(PATH|HOME|STARTUP)$/,
  /^(BASH_ENV|ENV|ZDOTDIR|PROMPT_COMMAND|IFS)$/,
  /^(PERL5LIB|PERL5OPT|RUBYLIB|RUBYOPT|JAVA_TOOL_OPTIONS|_JAVA_OPTIONS)$/,
  /^(HTTP|HTTPS|ALL|NO|FTP)_PROXY$/,
  /^SSL_CERT_(FILE|DIR)$/,
  /^(CURL_CA_BUNDLE|REQUESTS_CA_BUNDLE|GIT_SSL_CAINFO)$/,
];

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** The variables of a way to sign in that are applied, and the names of those that are not. */
export function safeEnv(env: Readonly<Record<string, unknown>> | null | undefined): {
  env: Record<string, string>;
  dropped: string[];
} {
  const kept: Record<string, string> = {};
  const dropped: string[] = [];
  for (const [name, value] of Object.entries(env ?? {})) {
    if (typeof value !== "string" || !NAME.test(name) || UNSAFE.some((one) => one.test(name.toUpperCase()))) {
      dropped.push(name);
    } else {
      kept[name] = value;
    }
  }
  return { env: kept, dropped };
}

/**
 * Whether arguments reach a program as they are however it is started. On Windows a
 * program installed with npm is a batch file, which reads its arguments again as a
 * command line: only arguments that mean the same either way are passed on.
 */
export function safeArgs(args: readonly unknown[] | null | undefined): args is readonly string[] {
  return (args ?? []).every((arg) => typeof arg === "string" && /^[A-Za-z0-9._:/=@+-]{1,200}$/.test(arg));
}

function isTerminal(method: AuthMethod): boolean {
  return method.type === "terminal";
}

/** Whether a way to sign in is one the agent does itself when asked. */
export function byAgent(method: AuthMethod): boolean {
  return method.type === undefined || method.type === null || method.type === "agent";
}

/** Whether a way to sign in can be offered: one the agent does, or a terminal one that is safe to run. */
export function usable(method: AuthMethod): boolean {
  return byAgent(method) || (isTerminal(method) && safeArgs(method.args));
}

/** What a terminal way of signing in runs: the agent's own program, with what the way adds. */
export function signInCommand(
  program: string,
  base: readonly string[],
  method: AuthMethod,
): { program: string; args: string[]; env: Record<string, string>; dropped: string[] } {
  const args = safeArgs(method.args) ? [...(method.args ?? [])] : [];
  return { program, args: [...base, ...args], ...safeEnv(method.env) };
}

/** The ways to sign in as a chat shows them. */
export function shownMethods(program: string, base: readonly string[], methods: readonly AuthMethod[]): SignInMethod[] {
  return methods.filter(usable).map((method) => {
    const description = typeof method.description === "string" && method.description !== "" ? method.description : undefined;
    if (!isTerminal(method)) {
      return { id: method.id, name: method.name, kind: "agent", ...(description ? { description } : {}) };
    }
    const command = signInCommand(program, base, method);
    const names = Object.keys(command.env);
    return {
      id: method.id,
      name: method.name,
      kind: "terminal",
      ...(description ? { description } : {}),
      runs: commandLine({ program: command.program, args: command.args }),
      ...(names.length > 0 ? { sets: names } : {}),
      ...(command.dropped.length > 0 ? { dropped: command.dropped } : {}),
    };
  });
}
