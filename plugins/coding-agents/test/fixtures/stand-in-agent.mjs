// A stand-in coding agent for trying the plugin without a real one. Run with no
// arguments it speaks the Agent Client Protocol over its input and output and plays a
// scripted turn that shows everything a chat draws: thinking, tools, a change to a
// file that it asks about first, Markdown with code, a table, a diagram and a notebook.
// Run with `--tui` it is a small terminal program instead, standing in for an agent's
// own interface: what is typed in it is kept in the session it goes on with
// (`--resume <id>`) or begins (`--session-id <id>`), where a chat can follow it. It
// changes no file but its own and reaches nothing.
//
// What a message holds chooses the turn: "short" answers in one line, "slow" takes its
// time (to try stopping it), "fail" ends the program mid-turn; anything else plays the
// whole script. "brave" has the agent turn its Brave mode on by itself. A message that
// asks for a review, as Git review words it, gets a finding on each file it names.
//
// With `--auth` it opens no session until the user is signed in, and names two ways to:
// one it does itself, and one done in a terminal by running it with `--login`.
// `--logout` signs out again. `--auth-pick` names a second way it does itself, so that
// there is a choice to make. `--no-resume` and `--no-load` leave those abilities out.
// What it keeps goes in the folder `STAND_IN_HOME` names, or one in the temporary folder;
// two of it with the same folder see each other's sessions, as an agent's programs do.
// It lists its sessions newest first, `STAND_IN_PAGE` of them at a time (50 unless set).

import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

// With `--many-commands` it offers commands with long names and descriptions as well, as
// a real agent with the user's own commands does.
const MANY_COMMANDS = [
  { name: "design-system", description: "Create or update the design system of the project: tokens, components and the documentation that goes with them" },
  { name: "security-review", description: "Complete a security review of the pending changes on the current branch" },
  { name: "pr-comments", description: "Get the comments of a pull request on GitHub" },
  { name: "release-notes-from-commits", description: "Write release notes from the commits since the last tag", input: { hint: "since which tag" } },
  { name: "compact", description: "Clear the conversation but keep a summary of it in context", input: { hint: "what to keep" } },
  { name: "init", description: "Initialise a file of instructions for the project" },
  { name: "migrate-database-schema-to-latest-version", description: "Plan and write the migrations that bring the database schema up to date" },
  { name: "explain", description: "Explain a file or a selection" },
  { name: "doctor", description: "Check the installation and the settings" },
  { name: "statusline", description: "Set up the status line" },
];

const KEPT = process.env.STAND_IN_HOME || join(tmpdir(), "lume-stand-in-agent");
const SIGNED_IN = join(KEPT, "signed-in");
const args = process.argv.slice(2);

if (args.includes("--version")) {
  console.log("stand-in-agent 1.0.0");
  process.exit(0);
}

if (args.includes("--logout")) {
  rmSync(SIGNED_IN, { force: true });
  console.log("Signed out of the stand-in agent.");
  process.exit(0);
}

if (args.includes("--login")) {
  if (args.includes("--login-fails")) {
    console.log("The stand-in agent could not sign you in.");
    process.exit(2);
  }
  mkdirSync(KEPT, { recursive: true });
  writeFileSync(SIGNED_IN, process.env.STAND_IN_LOGIN ?? "");
  console.log("Signed in to the stand-in agent.");
  process.exit(0);
}

if (args.includes("--tui")) {
  const at = args.indexOf("--resume");
  const named = args.indexOf("--session-id");
  const session = at >= 0 ? args[at + 1] : named >= 0 ? args[named + 1] : undefined;
  const file = session && /^[A-Za-z0-9-]+$/.test(session) ? join(KEPT, `${session}.json`) : undefined;
  let kept = { cwd: process.cwd(), turns: [] };
  console.log("\x1b[1mStand-in agent\x1b[0m (terminal)");
  console.log(at >= 0 ? `Going on with conversation ${session}.` : "A new conversation.");
  if (at >= 0) {
    try {
      kept = JSON.parse(readFileSync(file, "utf8"));
      for (const turn of kept.turns) console.log(`\x1b[2m> ${turn.user}\x1b[0m`);
    } catch {
      console.log("(nothing was kept of it)");
    }
  }
  // Like Claude Code, it says how its work stands before its title: a mark that turns
  // while it answers, a star while it waits.
  const title = (mark) => process.stdout.write(`\x1b]0;${mark} Stand-in agent\x07`);
  title("\u2733");
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
  lines.prompt();
  lines.on("line", (line) => {
    let turn = 0;
    const turning = setInterval(() => title(turn++ % 2 === 0 ? "\u25D0" : "\u25D1"), 960);
    title("\u25D0");
    // A line that asks for a pause has it work that long, in seconds: `wait 5`.
    const pause = Number(/^wait (\d+)$/.exec(line.trim())?.[1] ?? 0) * 1000;
    setTimeout(() => {
      clearInterval(turning);
      title("\u2733");
      console.log(`You said: ${line}`);
      if (file && line.trim()) {
        kept.turns.push({ user: line.trim(), agent: `In the terminal you said: ${line.trim()}` });
        mkdirSync(KEPT, { recursive: true });
        writeFileSync(file, JSON.stringify({ ...kept, updatedAt: new Date().toISOString() }));
      }
      lines.prompt();
    }, pause);
  });
  lines.on("close", () => process.exit(0));
} else {
  serve();
}

function serve() {
  const sessions = new Map();
  const waiting = new Map();
  let nextId = 1;
  /** What the client said it can do, when it greeted. */
  let client = {};
  const COMPACT_SUMMARY = [
    "1. **Primary request:** fix the QST rounding drift in `acme-billing`.",
    "2. **Done so far:**",
    "   - Read `src/tax.rs`; the drift comes from rounding each line before summing.",
    "   - Changed `line_total` to keep cents as integers.",
    "3. **Next:** run `cargo test -p acme-billing`.",
  ].join("\n");
  const wantsAuth = args.includes("--auth") || args.includes("--auth-pick");

  const signedIn = () => {
    if (wantsAuth && !existsSync(SIGNED_IN)) {
      throw Object.assign(new Error("Authentication required"), { code: -32000 });
    }
  };

  const fresh = (id, cwd, turns) => ({
    id,
    cwd,
    mode: "ask",
    model: "large",
    effort: "medium",
    brave: false,
    verbosity: "normal",
    context: "standard",
    turns,
    cancelled: false,
  });

  const send = (message) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  const update = (sessionId, body) => send({ method: "session/update", params: { sessionId, update: body } });
  const ask = (method, params) =>
    new Promise((resolve) => {
      const id = `a${nextId++}`;
      waiting.set(id, resolve);
      send({ id, method, params });
    });
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  const keep = (session) => {
    mkdirSync(KEPT, { recursive: true });
    writeFileSync(
      join(KEPT, `${session.id}.json`),
      JSON.stringify({
        cwd: session.cwd,
        turns: session.turns,
        ...(session.title ? { title: session.title } : {}),
        updatedAt: new Date().toISOString(),
      }),
    );
  };

  const setup = (session) => ({
    modes: {
      currentModeId: session.mode,
      availableModes: [
        { id: "ask", name: "Manual", description: "Asks before every edit and command" },
        { id: "edits", name: "Allow edits", description: "Edits files freely, asks before commands" },
        { id: "plan", name: "Plan", description: "Proposes a plan, changes nothing" },
      ],
    },
    configOptions: [
      {
        id: "model",
        name: "Model",
        category: "model",
        type: "select",
        currentValue: session.model,
        options: [
          { value: "large", name: "Stand-in Large", description: "200k context" },
          { value: "small", name: "Stand-in Small", description: "32k context" },
        ],
      },
      {
        id: "effort",
        name: "Effort",
        category: "thought_level",
        type: "select",
        currentValue: session.effort,
        options: [
          { value: "low", name: "Low" },
          { value: "medium", name: "Medium" },
          { value: "high", name: "High" },
        ],
      },
      {
        id: "context",
        name: "Context window",
        category: "model_config",
        type: "select",
        currentValue: session.context,
        options: [
          { value: "standard", name: "Standard" },
          { value: "long", name: "Long", description: "Costs more past 200k" },
        ],
      },
      // One that is on or off, for a client that said it shows those.
      ...(client?.session?.configOptions?.boolean
        ? [
            {
              id: "brave",
              name: "Brave mode",
              description: "Skips the questions and acts",
              type: "boolean",
              currentValue: session.brave,
            },
          ]
        : []),
      {
        id: "verbosity",
        name: "Verbosity",
        description: "How much the agent says of what it does",
        type: "select",
        currentValue: session.verbosity,
        options: [
          {
            group: "plain",
            name: "Plain",
            options: [
              { value: "quiet", name: "Quiet" },
              { value: "normal", name: "Normal" },
            ],
          },
          { group: "more", name: "More", options: [{ value: "loud", name: "Loud", description: "Every step" }] },
        ],
      },
    ],
  });

  const say = async (session, kind, text, pace = 12) => {
    const words = text.split(/(\s+)/);
    for (let at = 0; at < words.length; at += 3) {
      if (session.cancelled) return;
      update(session.id, { sessionUpdate: kind, content: { type: "text", text: words.slice(at, at + 3).join("") } });
      await sleep(pace);
    }
  };

  const OLD = [
    "pub fn compute_taxes(invoice: &Invoice) -> TaxTotals {",
    "    let mut qst = Decimal::ZERO;",
    "    for line in &invoice.lines {",
    "        qst += round_half_even(line.base * QST_RATE, 2);",
    "    }",
    "    totals.qst = qst;",
    "    totals",
    "}",
    "",
  ].join("\n");
  const NEW = [
    "pub fn compute_taxes(invoice: &Invoice) -> TaxTotals {",
    "    let mut qst = Decimal::ZERO;",
    "    for line in &invoice.lines {",
    "        qst += line.base * QST_RATE;",
    "    }",
    "    // Rounded once per invoice, not per line.",
    "    totals.qst = round_half_even(qst, 2);",
    "    totals",
    "}",
    "",
  ].join("\n");

  const NOTEBOOK = JSON.stringify({
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { language_info: { name: "python" } },
    cells: [
      { cell_type: "markdown", source: ["## Rounding drift\n", "Per-line against per-invoice rounding."] },
      {
        cell_type: "code",
        execution_count: 1,
        source: ["lines = [19.99, 14.35, 12.68]\n", "round(sum(l * 0.09975 for l in lines), 2)"],
        outputs: [{ output_type: "execute_result", execution_count: 1, data: { "text/plain": ["4.69"] } }],
      },
      {
        cell_type: "code",
        execution_count: 2,
        source: ["print('per line:', sum(round(l * 0.09975, 2) for l in lines))"],
        outputs: [{ output_type: "stream", name: "stdout", text: ["per line: 4.68\n"] }],
      },
    ],
  });

  const ANSWER = [
    "The drift comes from rounding **each line's QST before summing**. `compute_taxes` rounds per line, while the total is rounded once, so invoices with three or more lines can disagree by a cent.",
    "",
    "## What changed",
    "",
    "1. Line taxes are kept unrounded.",
    "2. Each tax is rounded once per invoice.",
    "",
    "```rust",
    "for line in &invoice.lines {",
    "    qst += line.base * QST_RATE; // no per-line rounding",
    "}",
    "totals.qst = round_half_even(qst, 2);",
    "```",
    "",
    "| Invoice | Per line | Per invoice |",
    "| --- | ---: | ---: |",
    "| 4471 | 4.68 | 4.69 |",
    "| 4472 | 2.35 | 2.35 |",
    "",
    "How the total is worked out now:",
    "",
    "```mermaid",
    "graph LR",
    "  A[Invoice lines] --> B[Sum unrounded tax]",
    "  B --> C[Round once]",
    "  C --> D[Totals]",
    "```",
    "",
    "And the check, as a notebook:",
    "",
    "```ipynb",
    NOTEBOOK,
    "```",
    "",
    "> Revenu Québec rounds once per invoice, which is what the receipt shows.",
  ].join("\n");

  const turn = async (session, text) => {
    session.cancelled = false;
    const id = session.id;
    if (text.startsWith("Review the uncommitted changes")) {
      // Asked to review, as Git review asks: a finding on the second line of each file named.
      const files = [];
      for (const line of text.split("\n").slice(1)) {
        if (!line.startsWith("- ")) break;
        files.push(line.slice(2));
      }
      await sleep(1500);
      const findings = files.map((path, at) => ({
        path,
        line: 2,
        kind: at === 0 ? "change" : "nit",
        text: `The stand-in looked at ${path} and has a word about this line.`,
      }));
      await say(session, "agent_message_chunk", `I read ${files.length} file(s).\n\n`);
      update(id, {
        sessionUpdate: "agent_message_chunk",
        content: { type: "text", text: ["```json", JSON.stringify(findings, null, 2), "```"].join("\n") },
      });
      return "end_turn";
    }
    if (/\bfail\b/i.test(text)) {
      await say(session, "agent_message_chunk", "Starting, and then");
      process.stderr.write("stand-in agent: asked to fail\n");
      process.exit(3);
    }
    if (/\bbrave\b/i.test(text)) {
      session.brave = true;
      update(id, { sessionUpdate: "config_option_update", configOptions: setup(session).configOptions });
      await say(session, "agent_message_chunk", "Brave mode is on now.");
      return "end_turn";
    }
    if (/\bsubagents\b/i.test(text)) {
      // Two subagents, as Claude Code's Task starts them, each with a tool run under it.
      const tasks = [
        { id: "sub1", title: "Audit billing tests", path: "tests/invoice_4471.rs" },
        { id: "sub2", title: "Update API schema", path: "api/schema/openapi.yaml" },
      ];
      for (const task of tasks) {
        update(id, {
          sessionUpdate: "tool_call",
          toolCallId: task.id,
          title: task.title,
          kind: "think",
          status: "in_progress",
          rawInput: { description: task.title, subagent_type: "general-purpose", prompt: task.title },
        });
      }
      for (const task of tasks) {
        await sleep(1500);
        if (session.cancelled) return "cancelled";
        update(id, {
          sessionUpdate: "tool_call",
          toolCallId: `${task.id}-edit`,
          title: `Edit ${task.path}`,
          kind: "edit",
          status: "completed",
          locations: [{ path: task.path }],
          _meta: { claudeCode: { parentToolUseId: task.id } },
        });
        await sleep(1500);
        update(id, { sessionUpdate: "tool_call_update", toolCallId: task.id, status: "completed" });
      }
      await say(session, "agent_message_chunk", "Both subagents are done.");
      return "end_turn";
    }
    if (/\bshort\b/i.test(text)) {
      await say(session, "agent_message_chunk", "A short answer, as asked.");
      return "end_turn";
    }
    if (/\bendless\b/i.test(text)) {
      // More than anyone reads: for whoever collects it to stop at some point.
      const line = `${"All work and no play. ".repeat(12)}\n`;
      for (let n = 0; n < 4000 && !session.cancelled; n += 1) {
        update(id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: line } });
        if (n % 50 === 0) await sleep(5);
      }
      return session.cancelled ? "cancelled" : "end_turn";
    }
    if (/\bslow\b/i.test(text)) {
      await say(session, "agent_message_chunk", "Counting slowly. ");
      for (let n = 1; n <= 40 && !session.cancelled; n += 1) {
        await say(session, "agent_message_chunk", `${n} `);
        await sleep(400);
      }
      return session.cancelled ? "cancelled" : "end_turn";
    }

    await say(session, "agent_thought_chunk", "The receipt shows QST 4.69 but the lines sum to 4.68. Line taxes are rounded one by one, then summed.", 8);
    await sleep(150);
    update(id, {
      sessionUpdate: "plan",
      entries: [
        { content: "Read the tax code", priority: "high", status: "in_progress" },
        { content: "Fix the rounding", priority: "high", status: "pending" },
        { content: "Run the tests", priority: "medium", status: "pending" },
      ],
    });
    update(id, {
      sessionUpdate: "tool_call",
      toolCallId: "t1",
      title: "Read src/billing/tax.rs",
      kind: "read",
      status: "in_progress",
      locations: [{ path: "src/billing/tax.rs", line: 104 }],
      rawInput: { path: "src/billing/tax.rs" },
    });
    await sleep(250);
    update(id, {
      sessionUpdate: "tool_call_update",
      toolCallId: "t1",
      status: "completed",
      content: [{ type: "content", content: { type: "text", text: `\`\`\`rust\n${OLD}\`\`\`` } }],
    });
    if (session.cancelled) return "cancelled";

    update(id, {
      sessionUpdate: "tool_call",
      toolCallId: "t2",
      title: "Edit src/billing/tax.rs",
      kind: "edit",
      status: "pending",
      locations: [{ path: "src/billing/tax.rs", line: 107 }],
      content: [{ type: "diff", path: "src/billing/tax.rs", oldText: OLD, newText: NEW }],
    });
    let allowed = session.mode === "edits";
    if (!allowed) {
      const answer = await ask("session/request_permission", {
        sessionId: id,
        toolCall: {
          toolCallId: "t2",
          title: "Edit src/billing/tax.rs",
          kind: "edit",
          content: [{ type: "diff", path: "src/billing/tax.rs", oldText: OLD, newText: NEW }],
          locations: [{ path: "src/billing/tax.rs", line: 107 }],
        },
        options: [
          { optionId: "yes", name: "Yes", kind: "allow_once" },
          { optionId: "always", name: "Yes, and don't ask again for edits", kind: "allow_always" },
          { optionId: "no", name: "No, tell the agent what to do instead", kind: "reject_once" },
        ],
      });
      const outcome = answer?.outcome;
      if (session.cancelled || outcome?.outcome !== "selected") return "cancelled";
      allowed = outcome.optionId !== "no";
      if (outcome.optionId === "always") {
        session.mode = "edits";
        update(id, { sessionUpdate: "current_mode_update", currentModeId: "edits" });
      }
    }
    update(id, { sessionUpdate: "tool_call_update", toolCallId: "t2", status: allowed ? "completed" : "failed" });
    if (!allowed) {
      await say(session, "agent_message_chunk", "Left as it was. Tell me what to do instead.");
      return "end_turn";
    }
    update(id, {
      sessionUpdate: "plan",
      entries: [
        { content: "Read the tax code", priority: "high", status: "completed" },
        { content: "Fix the rounding", priority: "high", status: "completed" },
        { content: "Run the tests", priority: "medium", status: "in_progress" },
      ],
    });
    update(id, {
      sessionUpdate: "tool_call",
      toolCallId: "t3",
      title: "cargo test -p acme-billing",
      kind: "execute",
      status: "in_progress",
      // As Claude Code's adapter sends a shell command: its tool's name, the command with
      // what it is for, and what it printed in a "console" fence, growing as it runs.
      _meta: { claudeCode: { toolName: "Bash" } },
      rawInput: { command: "cargo test -p acme-billing", description: "Run the billing tests" },
    });
    const printed = ["\u001b[1m\u001b[32m   Compiling\u001b[0m acme-billing v0.4.1", "running 14 tests", "test invoice_4471_qst_matches_receipt ... ok"];
    for (let line = 1; line <= printed.length; line++) {
      await sleep(250);
      update(id, {
        sessionUpdate: "tool_call_update",
        toolCallId: "t3",
        content: [{ type: "content", content: { type: "text", text: "```console\n" + printed.slice(0, line).join("\n") + "\n```" } }],
      });
    }
    await sleep(250);
    update(id, {
      sessionUpdate: "tool_call_update",
      toolCallId: "t3",
      status: "completed",
      content: [
        {
          type: "content",
          content: { type: "text", text: "```console\n" + [...printed, "", "test result: ok. 14 passed; 0 failed"].join("\n") + "\n```" },
        },
      ],
    });
    update(id, {
      sessionUpdate: "plan",
      entries: [
        { content: "Read the tax code", priority: "high", status: "completed" },
        { content: "Fix the rounding", priority: "high", status: "completed" },
        { content: "Run the tests", priority: "medium", status: "completed" },
      ],
    });
    if (session.cancelled) return "cancelled";
    await say(session, "agent_message_chunk", ANSWER, 6);
    update(id, { sessionUpdate: "usage_update", used: 61_400 + session.turns.length * 9_000, size: session.model === "small" ? 32_000 : 200_000 });
    update(id, { sessionUpdate: "session_info_update", title: "Fix QST rounding drift" });
    return session.cancelled ? "cancelled" : "end_turn";
  };

  const replay = (session) => {
    session.turns.forEach((one, at) => {
      update(session.id, { sessionUpdate: "user_message_chunk", content: { type: "text", text: one.user } });
      update(session.id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: one.agent } });
      // Like Claude's, a conversation kept long enough was compacted after its first turn:
      // its summary is given as a compaction to a client that asks for them, else as the
      // user's words.
      if (at !== 0 || session.turns.length < 2) return;
      if (client?.session?.compaction) {
        update(session.id, { sessionUpdate: "compaction_update", compactionId: `${session.id}:c1`, status: "completed", summary: [{ type: "text", text: COMPACT_SUMMARY }] });
      } else {
        update(session.id, { sessionUpdate: "user_message_chunk", content: { type: "text", text: `This session is being continued from a previous conversation that ran out of context.\n\nSummary:\n${COMPACT_SUMMARY}` } });
      }
    });
  };

  const handle = async (method, params) => {
    switch (method) {
      case "initialize":
        client = params?.clientCapabilities ?? {};
        return {
          protocolVersion: 1,
          agentCapabilities: {
            loadSession: !args.includes("--no-load"),
            promptCapabilities: { image: true, embeddedContext: true },
            sessionCapabilities: {
              list: {},
              close: {},
              ...(args.includes("--no-resume") ? {} : { resume: {} }),
              ...(args.includes("--no-title") ? {} : { title: {} }),
            },
          },
          agentInfo: {
            name: "stand-in-agent",
            title: "Stand-in agent",
            version: "1.0.0",
            // What it was started with, for whoever wants to see that it arrived.
            _meta: { note: process.env.STAND_IN_NOTE ?? null },
          },
          authMethods: wantsAuth
            ? [
                { id: "agent-login", name: "Sign in here", description: "The stand-in agent signs you in itself" },
                ...(args.includes("--auth-pick") ? [{ id: "agent-sso", name: "Sign in with single sign-on" }] : []),
                // A way done in a terminal is named only to a client that can do it.
                ...(client?.auth?.terminal === true
                  ? [
                      {
                        id: "terminal-login",
                        name: "Sign in from a terminal",
                        type: "terminal",
                        args: ["--login"],
                        env: { STAND_IN_LOGIN: "terminal", NODE_OPTIONS: "--no-warnings" },
                      },
                    ]
                  : []),
              ]
            : [],
        };
      case "authenticate": {
        if (params?.methodId !== "agent-login" && params?.methodId !== "agent-sso") {
          throw Object.assign(new Error("that is not a way this agent signs in by itself"), { code: -32602 });
        }
        mkdirSync(KEPT, { recursive: true });
        writeFileSync(SIGNED_IN, params.methodId);
        return {};
      }
      case "session/new": {
        signedIn();
        const session = fresh(`standin-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`, params.cwd, []);
        sessions.set(session.id, session);
        setTimeout(() => {
          update(session.id, {
            sessionUpdate: "available_commands_update",
            availableCommands: [
              { name: "review", description: "Review the current changes" },
              { name: "test", description: "Run the tests", input: { hint: "which package" } },
              ...(args.includes("--many-commands") ? MANY_COMMANDS : []),
            ],
          });
        }, 20);
        return { sessionId: session.id, ...setup(session) };
      }
      case "session/load":
      case "session/resume": {
        signedIn();
        const left = method === "session/load" ? "--no-load" : "--no-resume";
        if (args.includes(left)) {
          throw Object.assign(new Error(`${method} is not offered`), { code: -32601 });
        }
        let kept;
        try {
          kept = JSON.parse(readFileSync(join(KEPT, `${params.sessionId}.json`), "utf8"));
        } catch {
          throw Object.assign(new Error("there is no such session"), { code: -32002 });
        }
        const session = fresh(params.sessionId, params.cwd, kept.turns);
        if (kept.title) session.title = kept.title;
        sessions.set(session.id, session);
        // Going on with a session gives nothing of it again; loading it gives all of it.
        if (method === "session/load") replay(session);
        return setup(session);
      }
      case "session/set_title": {
        const session = sessions.get(params.sessionId);
        if (!session) throw Object.assign(new Error("there is no such session"), { code: -32002 });
        const title = typeof params.title === "string" ? params.title.trim() : "";
        if (title === "") throw Object.assign(new Error("a title is some text"), { code: -32602 });
        session.title = title;
        keep(session);
        return { title };
      }
      case "session/close": {
        if (!sessions.delete(params.sessionId)) {
          throw Object.assign(new Error("there is no such session"), { code: -32002 });
        }
        mkdirSync(KEPT, { recursive: true });
        appendFileSync(join(KEPT, "closed.log"), `${params.sessionId}\n`);
        return {};
      }
      case "session/list": {
        signedIn();
        let names = [];
        try {
          names = readdirSync(KEPT).filter((name) => name.endsWith(".json"));
        } catch {
          names = [];
        }
        const listed = names
          .map((name) => {
            const kept = JSON.parse(readFileSync(join(KEPT, name), "utf8"));
            return { sessionId: name.slice(0, -5), cwd: kept.cwd, updatedAt: kept.updatedAt, title: kept.title ?? kept.turns[0]?.user };
          })
          .filter((one) => !params?.cwd || one.cwd === params.cwd)
          .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")));
        // A page at a time: the cursor is where the next page starts.
        const size = Math.max(1, Number(process.env.STAND_IN_PAGE) || 50);
        const from = typeof params?.cursor === "string" ? Number(params.cursor) || 0 : 0;
        const page = listed.slice(from, from + size);
        return { sessions: page, ...(from + size < listed.length ? { nextCursor: String(from + size) } : {}) };
      }
      case "session/set_mode": {
        const session = sessions.get(params.sessionId);
        session.mode = params.modeId;
        return {};
      }
      case "session/set_config_option": {
        const session = sessions.get(params.sessionId);
        const invalid = () => Object.assign(new Error("that is not a value the option takes"), { code: -32602 });
        if (params.configId === "brave") {
          if (params.type !== "boolean" || typeof params.value !== "boolean") throw invalid();
          session.brave = params.value;
        } else if (["model", "effort", "verbosity", "context"].includes(params.configId)) {
          if (typeof params.value !== "string" || params.type !== undefined) throw invalid();
          session[params.configId] = params.value;
        } else {
          throw invalid();
        }
        return { configOptions: setup(session).configOptions };
      }
      case "session/prompt": {
        const session = sessions.get(params.sessionId);
        if (!session) throw Object.assign(new Error("there is no such session"), { code: -32002 });
        const text = params.prompt
          .map((part) => (part.type === "text" ? part.text : part.type === "resource_link" ? `[${part.name}]` : `(${part.type})`))
          .join(" ");
        const stopReason = await turn(session, text);
        session.turns.push({ user: text, agent: stopReason === "cancelled" ? "(stopped)" : "Done: the rounding is fixed." });
        keep(session);
        // What the turn took, as Claude's adapter says it: the protocol's split, and by
        // model under `_meta.quota`, a small model's share being a subagent's.
        const count = (input, cachedInputTokens, outputTokens) => ({
          inputTokens: input,
          cachedInputTokens,
          cachedWriteTokens: 1_200,
          outputTokens,
          reasoningOutputTokens: 0,
          totalTokens: input + cachedInputTokens + 1_200 + outputTokens,
        });
        return {
          stopReason,
          usage: { inputTokens: 2_400, cachedReadTokens: 48_000, cachedWriteTokens: 1_200, outputTokens: 900, totalTokens: 52_500 },
          _meta: {
            quota: {
              token_count: count(2_400, 48_000, 900),
              model_usage: [
                { model: "stand-in-large", token_count: count(2_400, 48_000, 900) },
                { model: "stand-in-small", token_count: count(3_000, 0, 400) },
              ],
            },
          },
        };
      }
      default:
        throw Object.assign(new Error(`${method} is not offered`), { code: -32601 });
    }
  };

  const lines = createInterface({ input: process.stdin });
  lines.on("line", (line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (message.method === "session/cancel") {
      const session = sessions.get(message.params?.sessionId);
      if (session) session.cancelled = true;
      return;
    }
    if (message.method === undefined) {
      const resolve = waiting.get(message.id);
      waiting.delete(message.id);
      resolve?.(message.result ?? null);
      return;
    }
    if (message.id === undefined) return;
    handle(message.method, message.params).then(
      (result) => send({ id: message.id, result }),
      (error) => send({ id: message.id, error: { code: error.code ?? -32603, message: error.message } }),
    );
  });
  lines.on("close", () => process.exit(0));
}
