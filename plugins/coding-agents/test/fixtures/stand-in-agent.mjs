// A stand-in coding agent for trying the plugin without a real one. Run with no
// arguments it speaks the Agent Client Protocol over its input and output and plays a
// scripted turn that shows everything a chat draws: thinking, tools, a change to a
// file that it asks about first, Markdown with code, a table, a diagram and a notebook.
// Run with `--tui` it is a small terminal program instead, standing in for an agent's
// own interface. It changes no file and reaches nothing.
//
// What a message holds chooses the turn: "short" answers in one line, "slow" takes its
// time (to try stopping it), "fail" ends the program mid-turn; anything else plays the
// whole script.

import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";

const KEPT = join(tmpdir(), "lume-stand-in-agent");
const args = process.argv.slice(2);

if (args.includes("--version")) {
  console.log("stand-in-agent 1.0.0");
  process.exit(0);
}

if (args.includes("--tui")) {
  const at = args.indexOf("--resume");
  const session = at >= 0 ? args[at + 1] : undefined;
  console.log("\x1b[1mStand-in agent\x1b[0m (terminal)");
  console.log(session ? `Going on with conversation ${session}.` : "A new conversation.");
  if (session) {
    try {
      const kept = JSON.parse(readFileSync(join(KEPT, `${session}.json`), "utf8"));
      for (const turn of kept.turns) console.log(`\x1b[2m> ${turn.user}\x1b[0m`);
    } catch {
      console.log("(nothing was kept of it)");
    }
  }
  const lines = createInterface({ input: process.stdin, output: process.stdout, prompt: "> " });
  lines.prompt();
  lines.on("line", (line) => {
    console.log(`You said: ${line}`);
    lines.prompt();
  });
  lines.on("close", () => process.exit(0));
} else {
  serve();
}

function serve() {
  const sessions = new Map();
  const waiting = new Map();
  let nextId = 1;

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
      JSON.stringify({ cwd: session.cwd, turns: session.turns, updatedAt: new Date().toISOString() }),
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
    if (/\bfail\b/i.test(text)) {
      await say(session, "agent_message_chunk", "Starting, and then");
      process.stderr.write("stand-in agent: asked to fail\n");
      process.exit(3);
    }
    if (/\bshort\b/i.test(text)) {
      await say(session, "agent_message_chunk", "A short answer, as asked.");
      return "end_turn";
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
      rawInput: { command: "cargo test -p acme-billing" },
    });
    await sleep(400);
    update(id, {
      sessionUpdate: "tool_call_update",
      toolCallId: "t3",
      status: "completed",
      content: [
        {
          type: "content",
          content: { type: "text", text: "running 14 tests\ntest invoice_4471_qst_matches_receipt ... ok\n\ntest result: ok. 14 passed; 0 failed" },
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
    for (const one of session.turns) {
      update(session.id, { sessionUpdate: "user_message_chunk", content: { type: "text", text: one.user } });
      update(session.id, { sessionUpdate: "agent_message_chunk", content: { type: "text", text: one.agent } });
    }
  };

  const handle = async (method, params) => {
    switch (method) {
      case "initialize":
        return {
          protocolVersion: 1,
          agentCapabilities: {
            loadSession: true,
            promptCapabilities: { image: true, embeddedContext: true },
            sessionCapabilities: { list: {} },
          },
          agentInfo: { name: "stand-in-agent", title: "Stand-in agent", version: "1.0.0" },
          authMethods: [],
        };
      case "session/new": {
        const session = {
          id: `standin-${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`,
          cwd: params.cwd,
          mode: "ask",
          model: "large",
          effort: "medium",
          turns: [],
          cancelled: false,
        };
        sessions.set(session.id, session);
        setTimeout(() => {
          update(session.id, {
            sessionUpdate: "available_commands_update",
            availableCommands: [
              { name: "review", description: "Review the current changes" },
              { name: "test", description: "Run the tests", input: { hint: "which package" } },
            ],
          });
        }, 20);
        return { sessionId: session.id, ...setup(session) };
      }
      case "session/load": {
        let kept;
        try {
          kept = JSON.parse(readFileSync(join(KEPT, `${params.sessionId}.json`), "utf8"));
        } catch {
          throw Object.assign(new Error("there is no such session"), { code: -32002 });
        }
        const session = {
          id: params.sessionId,
          cwd: params.cwd,
          mode: "ask",
          model: "large",
          effort: "medium",
          turns: kept.turns,
          cancelled: false,
        };
        sessions.set(session.id, session);
        replay(session);
        return setup(session);
      }
      case "session/list": {
        let names = [];
        try {
          names = readdirSync(KEPT).filter((name) => name.endsWith(".json"));
        } catch {
          names = [];
        }
        const listed = names
          .map((name) => {
            const kept = JSON.parse(readFileSync(join(KEPT, name), "utf8"));
            return { sessionId: name.slice(0, -5), cwd: kept.cwd, updatedAt: kept.updatedAt, title: kept.turns[0]?.user };
          })
          .filter((one) => !params?.cwd || one.cwd === params.cwd);
        return { sessions: listed };
      }
      case "session/set_mode": {
        const session = sessions.get(params.sessionId);
        session.mode = params.modeId;
        return {};
      }
      case "session/set_config_option": {
        const session = sessions.get(params.sessionId);
        if (params.configId === "model") session.model = params.value;
        if (params.configId === "effort") session.effort = params.value;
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
        return { stopReason };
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
