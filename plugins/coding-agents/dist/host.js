(function() {
	// src/host.ts
	var DEFAULT_PROGRAMS = "claude, codex, gemini, opencode, aider, qwen";
	/** The most text a send may hold. */
	var TEXT_MAX = 65536;
	/** The program in the front of each session, as the sessions last reported it. */
	var front = /* @__PURE__ */ new Map();
	/** A program's name without its folder and its ending: `C:\x\Claude.EXE` is `claude`. */
	function plain(program) {
		return (program.replace(/\\/g, "/").split("/").pop() ?? program).replace(/\.(exe|cmd|bat|ps1|sh|js|mjs)$/i, "").toLowerCase();
	}
	async function programs() {
		const set = await lume.settings.get("programs").catch(() => null);
		return (typeof set === "string" && set.trim() !== "" ? set : DEFAULT_PROGRAMS).split(",").map((name) => plain(name.trim())).filter((name) => name !== "");
	}
	async function agents() {
		const names = await programs();
		const sessions = await lume.sessions.list();
		const found = [];
		for (const session of sessions) {
			if (session.exited || !session.pane) continue;
			const program = [front.get(session.session), session.program].filter((program) => typeof program === "string").map(plain).find((name) => names.includes(name));
			if (program === void 0) continue;
			found.push({
				pane: session.pane,
				program,
				title: session.title ?? program,
				...session.cwd ? { cwd: session.cwd } : {}
			});
		}
		return found;
	}
	lume.sessions.onEvent((report) => {
		if (report.kind === "foreground") {
			const details = report.details;
			if (typeof details?.name === "string" && details.name !== "") front.set(report.session, details.name);
			else front.delete(report.session);
		} else if (report.kind === "exit") front.delete(report.session);
	});
	lume.services.export("list", () => agents());
	/** How long one ask about a send is held open before it is answered "still waiting". */
	var HOLD_MS = 2e4;
	/** The sends that were asked for, by ticket, until their outcome was read. */
	var sends = /* @__PURE__ */ new Map();
	var nextTicket = 1;
	lume.services.export("send", async (args) => {
		const asked = args;
		const pane = asked?.pane;
		const text = asked?.text;
		if (typeof pane !== "string" || typeof text !== "string" || text.trim() === "") throw new lume.LumeError("invalid", "A send names a pane and has some text.");
		if (text.length > TEXT_MAX) throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
		const agent = (await agents()).find((one) => one.pane === pane);
		if (!agent) throw new lume.LumeError("agents.not-running", "No coding agent is running in that pane.", { pane });
		const ticket = `s${Date.now().toString(36)}${nextTicket++}`;
		const outcome = { state: "waiting" };
		sends.set(ticket, outcome);
		const typed = `\x1b[200~${text.replace(/\x1b/g, "")}\x1b[201~\r`;
		lume.panes.write(pane, typed).then(() => {
			outcome.state = "sent";
		}, (error) => {
			const denied = error instanceof lume.LumeError && error.code === "denied";
			outcome.state = denied ? "declined" : "failed";
			outcome.message = error instanceof Error ? error.message : String(error);
		});
		return {
			ticket,
			pane,
			program: agent.program
		};
	});
	lume.services.export("outcome", async (args) => {
		const ticket = args?.ticket;
		const outcome = typeof ticket === "string" ? sends.get(ticket) : void 0;
		if (typeof ticket !== "string" || !outcome) throw new lume.LumeError("not_found", "There is no such send.");
		const until = Date.now() + HOLD_MS;
		while (outcome.state === "waiting" && Date.now() < until) await new Promise((resolve) => lume.timers.setTimeout(() => resolve(), 250));
		if (outcome.state !== "waiting") sends.delete(ticket);
		return { ...outcome };
	});
})();

//# sourceMappingURL=host.js.map