/**
 * The plugin's code. It keeps track of what runs in the front of each terminal, says
 * which terminals run a coding agent, and types text into one when another plugin
 * asks. Lume asks the user before each send, showing the text.
 */

/** An agent, as the plugins that ask are told of it. */
interface Agent {
  readonly pane: string;
  readonly program: string;
  readonly title: string;
  readonly cwd?: string;
}

const DEFAULT_PROGRAMS = "claude, codex, gemini, opencode, aider, qwen";

/** The most text a send may hold. */
const TEXT_MAX = 64 * 1024;

/** The program in the front of each session, as the sessions last reported it. */
const front = new Map<string, string>();

/** A program's name without its folder and its ending: `C:\x\Claude.EXE` is `claude`. */
function plain(program: string): string {
  const name = program.replace(/\\/g, "/").split("/").pop() ?? program;
  return name.replace(/\.(exe|cmd|bat|ps1|sh|js|mjs)$/i, "").toLowerCase();
}

async function programs(): Promise<string[]> {
  const set = await lume.settings.get("programs").catch(() => null);
  const text = typeof set === "string" && set.trim() !== "" ? set : DEFAULT_PROGRAMS;
  return text
    .split(",")
    .map((name) => plain(name.trim()))
    .filter((name) => name !== "");
}

async function agents(): Promise<Agent[]> {
  const names = await programs();
  const sessions = await lume.sessions.list();
  const found: Agent[] = [];
  for (const session of sessions) {
    if (session.exited || !session.pane) continue;
    // What runs in front, if the session said; otherwise what the terminal started.
    const running = [front.get(session.session), session.program]
      .filter((program): program is string => typeof program === "string")
      .map(plain);
    const program = running.find((name) => names.includes(name));
    if (program === undefined) continue;
    found.push({
      pane: session.pane,
      program,
      title: session.title ?? program,
      ...(session.cwd ? { cwd: session.cwd } : {}),
    });
  }
  return found;
}

lume.sessions.onEvent((report) => {
  if (report.kind === "foreground") {
    const details = report.details as { name?: string } | null;
    if (typeof details?.name === "string" && details.name !== "") {
      front.set(report.session, details.name);
    } else {
      front.delete(report.session);
    }
  } else if (report.kind === "exit") {
    front.delete(report.session);
  }
});

lume.services.export("list", () => agents());

/** How a send stands: the user is still reading it, or it went, or it did not. */
interface Outcome {
  state: "waiting" | "sent" | "declined" | "failed";
  message?: string;
}

/** How long one ask about a send is held open before it is answered "still waiting". */
const HOLD_MS = 20_000;

/** The sends that were asked for, by ticket, until their outcome was read. */
const sends = new Map<string, Outcome>();
let nextTicket = 1;

// A send answers at once with a ticket, and its outcome is asked for apart: the user
// is shown the text before it is typed, and may take longer to read it than a call
// between plugins may take.
lume.services.export("send", async (args) => {
  const asked = args as { pane?: unknown; text?: unknown } | null;
  const pane = asked?.pane;
  const text = asked?.text;
  if (typeof pane !== "string" || typeof text !== "string" || text.trim() === "") {
    throw new lume.LumeError("invalid", "A send names a pane and has some text.");
  }
  if (text.length > TEXT_MAX) {
    throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
  }
  // Only into a terminal that runs an agent now: never into a shell, which would run it.
  const agent = (await agents()).find((one) => one.pane === pane);
  if (!agent) {
    throw new lume.LumeError("agents.not-running", "No coding agent is running in that pane.", {
      pane,
    });
  }
  const ticket = `s${Date.now().toString(36)}${nextTicket++}`;
  const outcome: Outcome = { state: "waiting" };
  sends.set(ticket, outcome);
  // Pasted as one piece, so its line breaks do not send it early, and then sent: one
  // thing typed, so the user is asked once.
  const typed = `\x1b[200~${text.replace(/\x1b/g, "")}\x1b[201~\r`;
  lume.panes.write(pane, typed).then(
    () => {
      outcome.state = "sent";
    },
    (error: unknown) => {
      const denied = error instanceof lume.LumeError && error.code === "denied";
      outcome.state = denied ? "declined" : "failed";
      outcome.message = error instanceof Error ? error.message : String(error);
    },
  );
  return { ticket, pane, program: agent.program };
});

lume.services.export("outcome", async (args) => {
  const ticket = (args as { ticket?: unknown } | null)?.ticket;
  const outcome = typeof ticket === "string" ? sends.get(ticket) : undefined;
  if (typeof ticket !== "string" || !outcome) {
    throw new lume.LumeError("not_found", "There is no such send.");
  }
  const until = Date.now() + HOLD_MS;
  while (outcome.state === "waiting" && Date.now() < until) {
    await new Promise<void>((resolve) => lume.timers.setTimeout(() => resolve(), 250));
  }
  if (outcome.state !== "waiting") sends.delete(ticket);
  return { ...outcome };
});
