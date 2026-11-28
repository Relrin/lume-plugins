(function() {
	// src/shared.ts
	/** What the plugin's code and its view say to each other, written once for both. */
	/** The calls the view makes of the plugin's code, by name. */
	var CALLS = {
		snapshot: "snapshot",
		activate: "activate",
		openWorkspace: "open-workspace",
		showRex: "show-rex",
		openFolder: "open-folder",
		emptyWorkspace: "empty-workspace",
		newTerminal: "new-terminal",
		newSession: "new-session",
		pin: "pin"
	};
	/** The events the plugin's code sends its view. */
	var EVENTS = {
		snapshot: "snapshot",
		problem: "problem"
	};
	/** The plugin's views, by the names the manifest gives them. */
	var VIEWS = { sidebar: "sidebar" };
	var FLAG_KEYS = [
		"branch",
		"git",
		"pr",
		"time",
		"subs",
		"quiet"
	];
	/** The add-on the agents are asked of, and its service and event. */
	var AGENTS = {
		plugin: "addons.coding-agents",
		sessions: "sessions",
		start: "start"
	};
	var DEFAULT_SETTINGS = {
		layout: "tabs",
		detail: "balanced",
		density: "comfortable",
		overrides: {},
		terminals: false
	};
	/** The order the states are listed in: what needs the user first. */
	var STATES = [
		"wait",
		"work",
		"done",
		"idle"
	];
	/** How an agent is marked, and what the mark is called. */
	function tileOf(agent) {
		if (agent.provider === "ollama" || agent.agent === "qwen") return {
			tile: "local",
			kindLabel: "Local model"
		};
		if (agent.agent === "claude") return {
			tile: "claude",
			kindLabel: "Claude Code"
		};
		if (agent.agent === "codex") return {
			tile: "codex",
			kindLabel: "Codex"
		};
		return {
			tile: "other",
			kindLabel: agent.label.replace(/ on .*$/, "")
		};
	}
	/** What a row is called from what its session says, named by its program where it says a path. */
	function titled(said, fallback) {
		const text = said?.trim() ?? "";
		if (text === "") return fallback;
		return /^(?:[a-z]:)?[\\/][^\s]*$/i.test(text) ? programName(text) : text;
	}
	/** An agent as a row of the list. */
	function agentItem(agent) {
		return {
			key: agent.key,
			type: "agent",
			title: titled(agent.title, agent.label),
			state: agent.state,
			since: agent.since,
			pane: agent.pane,
			...tileOf(agent),
			...agent.place?.label === void 0 ? {} : { sub: agent.place.label },
			subs: (agent.subs ?? []).map((sub) => ({
				key: sub.key,
				title: sub.title,
				state: sub.state,
				since: sub.since
			}))
		};
	}
	/** Agents first, what needs the user before what does not, the latest first within a state. */
	function inOrder(items) {
		const rank = (item) => item.type === "term" ? STATES.length : STATES.indexOf(item.state);
		return items.sort((a, b) => rank(a) - rank(b) || (b.since ?? 0) - (a.since ?? 0));
	}
	/** Which of the tints a name is drawn in: the same one each time. */
	function tintOf(name) {
		let hash = 2166136261;
		for (let at = 0; at < name.length; at += 1) {
			hash ^= name.charCodeAt(at);
			hash = Math.imul(hash, 16777619);
		}
		return (hash >>> 0) % 5;
	}
	/** The letter on a workspace's tile. */
	function letterOf(name) {
		const first = [...name.trim()][0];
		return first === void 0 ? "?" : first.toUpperCase();
	}
	/** What a host's row says at its right. */
	function metaOf(host) {
		if (host.kind === "local") return "local";
		if (host.kind === "ssh") return "SSH";
		if (host.kind === "wsl") return "WSL";
		switch (host.state) {
			case "connected": return host.latencyMs === void 0 ? "Rex" : `Rex · ${host.latencyMs} ms`;
			case "connecting": return "connecting…";
			case "waiting":
			case "failed": return "offline";
			case "idle": return "Rex";
		}
	}
	/** A name for a new workspace that none has yet: `workspace-1`, `workspace-2`… */
	function freeName(taken, base = "workspace") {
		const names = new Set(taken);
		for (let n = 1;; n += 1) {
			const name = `${base}-${n}`;
			if (!names.has(name)) return name;
		}
	}
	/** A program as it is named: its file's name, without a folder or `.exe`. */
	function programName(program) {
		return (program.split(/[\\/]/).pop() ?? program).replace(/\.exe$/i, "") || program;
	}
	/** A terminal as a row of the list. */
	function itemOf(session) {
		const title = titled(session.title, programName(session.program));
		return {
			key: session.session,
			type: "term",
			title,
			state: "idle",
			...session.pane === void 0 ? {} : { pane: session.pane },
			...session.place?.label === void 0 ? {} : { sub: session.place.label },
			subs: []
		};
	}
	/** The hosts, each with its workspaces, as the sidebar lists them. */
	function build(told) {
		const byWorkspace = /* @__PURE__ */ new Map();
		const put = (workspace, item) => {
			const items = byWorkspace.get(workspace) ?? [];
			items.push(item);
			byWorkspace.set(workspace, items);
		};
		const agents = told.agents ?? [];
		const agentSessions = new Set(agents.flatMap((agent) => agent.session === void 0 ? [] : [agent.session]));
		const paneWorkspace = new Map(told.panes.map((one) => [one.pane, one.workspace]));
		for (const session of told.sessions) {
			if (session.exited || session.workspace === void 0) continue;
			if (session.pane !== void 0 && !paneWorkspace.has(session.pane)) paneWorkspace.set(session.pane, session.workspace);
			if (agentSessions.has(session.session)) continue;
			put(session.workspace, itemOf(session));
		}
		/** Agents in a server's layout, which is no workspace's: they go under its session on show. */
		const onServer = [];
		for (const agent of agents) {
			const workspace = paneWorkspace.get(agent.pane);
			if (workspace !== void 0) put(workspace, agentItem(agent));
			else onServer.push(agentItem(agent));
		}
		const inUse = told.focus?.workspace ?? told.workspaces.find((one) => one.current)?.name;
		const local = told.workspaces.map((workspace) => {
			const open = workspace.open || workspace.holds;
			return {
				key: `local:${workspace.name}`,
				name: workspace.name,
				letter: letterOf(workspace.name),
				tint: tintOf(workspace.name),
				open,
				current: open && workspace.name === inUse,
				items: open ? inOrder(byWorkspace.get(workspace.name) ?? []) : []
			};
		});
		return told.hosts.map((host) => {
			if (host.kind === "local") return {
				id: host.id,
				kind: host.kind,
				label: host.label,
				meta: metaOf(host),
				adds: true,
				spaces: local
			};
			const spaces = (host.sessions ?? []).map((session) => ({
				key: `${host.id}:${session.id}`,
				name: session.name,
				letter: letterOf(session.name),
				tint: tintOf(session.name),
				open: session.shown,
				current: session.shown,
				rex: {
					host: host.id,
					session: session.id
				},
				items: session.shown ? inOrder(onServer.splice(0)) : []
			}));
			return {
				id: host.id,
				kind: host.kind,
				label: host.label,
				meta: metaOf(host),
				adds: host.kind === "rex" && (host.state === "connected" || host.state === "idle"),
				spaces
			};
		});
	}
	var DETAILS = [
		"detailed",
		"balanced",
		"minimal"
	];
	/** The settings, from what the configuration says, with anything unusable left at its default. */
	function settingsOf(given) {
		const read = typeof given === "object" && given !== null ? given : {};
		const overrides = {};
		const written = read["overrides"];
		if (typeof written === "object" && written !== null) for (const key of FLAG_KEYS) {
			const value = written[key];
			if (typeof value === "boolean") overrides[key] = value;
		}
		const detail = read["detail"];
		return {
			layout: read["layout"] === "split" ? "split" : DEFAULT_SETTINGS.layout,
			detail: DETAILS.includes(detail) ? detail : DEFAULT_SETTINGS.detail,
			density: read["density"] === "compact" ? "compact" : DEFAULT_SETTINGS.density,
			overrides,
			terminals: read["terminals"] === true
		};
	}
	// src/host.ts
	/**
	* The plugin's code. It follows the machines, the workspaces, the sessions and the pane
	* with the keyboard, keeps what the sidebar shows, and sends it to the open sidebar
	* whenever it changes. The view asks it to act: to show a pane, open a workspace or a
	* server's session, add a workspace or a terminal, and pin a row.
	*/
	/** Where pinned rows are kept, by their keys. */
	var PINNED_KEY = "pinned";
	/** How long changes that come together are gathered before the view is told once. */
	var GATHER_MS = 50;
	/** Session reports after which the list of sessions is read again. */
	var RELIST = /* @__PURE__ */ new Set([
		"exit",
		"title",
		"place",
		"foreground",
		"program_status"
	]);
	/** The panel's full id, as `lume.panel.*` names it. */
	var PANEL = `${lume.self.id}.${VIEWS.sidebar}`;
	var told = {
		hosts: [],
		workspaces: [],
		sessions: [],
		focus: null,
		panes: [],
		agents: null
	};
	var settings = settingsOf(null);
	var pinned = [];
	var revision = 0;
	/** The sidebar's open views, by instance: one per window that shows the panel. */
	var open = /* @__PURE__ */ new Set();
	var gathering = null;
	function snapshot() {
		return {
			revision,
			hosts: build(told),
			focus: told.focus,
			pinned,
			settings,
			agents: told.agents === null ? "missing" : "on"
		};
	}
	/** Tells the open sidebar what it shows, once for changes that come together. */
	function publish() {
		revision += 1;
		if (open.size === 0 || gathering !== null) return;
		gathering = lume.timers.setTimeout(() => {
			gathering = null;
			lume.views.post(VIEWS.sidebar, EVENTS.snapshot, snapshot()).catch(() => void 0);
		}, GATHER_MS);
	}
	function note(what) {
		return (error) => lume.log.warn(`${what} could not be read`, error);
	}
	/** The agent sessions, or null where the Coding agents add-on is not there to ask. */
	async function agentsNow() {
		try {
			const listed = await lume.services.call(AGENTS.plugin, AGENTS.sessions);
			hearAgents();
			return Array.isArray(listed) ? listed : [];
		} catch {
			return null;
		}
	}
	/** Reads the sessions again, with the panes they are in and the agents among them. */
	async function readSessions() {
		const [sessions, panes, agents] = await Promise.all([
			lume.sessions.list(),
			lume.workspace.panes().catch(() => told.panes),
			agentsNow()
		]);
		told = {
			...told,
			sessions,
			panes,
			agents
		};
		publish();
	}
	/** Reads the agents again, and the panes, a new chat's among them. */
	async function readAgents() {
		const [panes, agents] = await Promise.all([lume.workspace.panes().catch(() => told.panes), agentsNow()]);
		told = {
			...told,
			panes,
			agents
		};
		publish();
	}
	/** Reads everything again: at the start, and whenever a view opens. */
	async function readAll() {
		const [hosts, workspaces, sessions, focus, panes, agents] = await Promise.all([
			lume.hosts.list().catch((error) => (note("the hosts")(error), told.hosts)),
			lume.workspace.list().catch((error) => (note("the workspaces")(error), told.workspaces)),
			lume.sessions.list().catch((error) => (note("the sessions")(error), told.sessions)),
			lume.panes.focused().catch((error) => (note("the focus")(error), told.focus)),
			lume.workspace.panes().catch((error) => (note("the panes")(error), told.panes)),
			agentsNow()
		]);
		told = {
			hosts,
			workspaces,
			sessions,
			focus: focus ?? null,
			panes,
			agents
		};
		publish();
	}
	lume.workspace.onListChange((workspaces) => {
		told = {
			...told,
			workspaces
		};
		readSessions().catch(note("the sessions"));
		publish();
	});
	var hearing = false;
	/**
	* Listens for Coding agents saying its sessions changed (the event names no more than
	* that), once it was there to be asked: one added later is heard from then on.
	*/
	function hearAgents() {
		if (hearing) return;
		hearing = true;
		try {
			lume.services.onEvent(AGENTS.plugin, AGENTS.sessions, () => {
				readAgents().catch(note("the agents"));
			});
		} catch (error) {
			hearing = false;
			note("the agents' changes")(error);
		}
	}
	lume.hosts.onChange((hosts) => {
		told = {
			...told,
			hosts
		};
		publish();
	});
	lume.panes.onFocus((focus) => {
		told = {
			...told,
			focus: focus ?? null
		};
		readSessions().catch(note("the sessions"));
		publish();
	});
	lume.sessions.onEvent((report) => {
		if (RELIST.has(report.kind)) readSessions().catch(note("the sessions"));
	});
	lume.settings.onChange((given) => {
		settings = settingsOf(given);
		publish();
	});
	lume.settings.get().then((given) => {
		settings = settingsOf(given);
		publish();
	}).catch(note("the settings"));
	lume.kv.get(PINNED_KEY).then((stored) => {
		pinned = Array.isArray(stored) ? stored.filter((key) => typeof key === "string") : [];
		publish();
	}).catch(note("the pinned rows"));
	lume.views.onOpen((view) => {
		open.add(view.instance);
		readAll().catch(note("what the sidebar shows"));
	});
	lume.views.onClose((view) => {
		open.delete(view.instance);
	});
	lume.views.instances(VIEWS.sidebar).then((instances) => {
		for (const one of instances) open.add(one.instance);
		if (instances.length > 0) readAll().catch(note("what the sidebar shows"));
	}).catch(note("the open views"));
	/** A text argument a view gave, or a failure saying which is missing. */
	function text(args, key) {
		const value = args?.[key];
		if (typeof value !== "string" || value === "") throw new lume.LumeError("invalid", `the call needs \`${key}\``);
		return value;
	}
	lume.views.handle(CALLS.snapshot, () => snapshot());
	lume.views.handle(CALLS.activate, async (args) => {
		await lume.layout.apply({
			type: "focus",
			target: {
				type: "pane",
				pane: text(args, "pane")
			}
		});
	});
	lume.views.handle(CALLS.openWorkspace, async (args) => {
		await lume.commands.execute("lume.workspace.switch", { name: text(args, "name") });
	});
	lume.views.handle(CALLS.showRex, (args, from) => {
		const host = text(args, "host");
		const session = args?.["session"];
		lume.hosts.show(host, typeof session === "string" ? session : void 0).catch((error) => {
			const message = error instanceof Error ? error.message : String(error);
			lume.views.post(from.instance, EVENTS.problem, message).catch(() => void 0);
		});
		return null;
	});
	lume.views.handle(CALLS.openFolder, async () => {
		await lume.commands.execute("lume.workspace.open-folder");
	});
	lume.views.handle(CALLS.emptyWorkspace, async (args) => {
		const host = text(args, "host");
		const found = told.hosts.find((one) => one.id === host);
		if (found?.kind === "rex") {
			await lume.hosts.show(host);
			return;
		}
		if (found?.kind !== "local") throw new lume.LumeError("invalid", `workspaces are not added on ${found?.label ?? host} from here`);
		const workspaces = await lume.workspace.list();
		await lume.commands.execute("lume.workspace.new", { name: freeName(workspaces.map((workspace) => workspace.name)) });
	});
	/** Opens a terminal in a workspace. The new tab is the workspace in use's: that one is put on show first. */
	async function newTerminal(name) {
		if (told.workspaces.find((one) => one.current)?.name !== name) await lume.commands.execute("lume.workspace.switch", { name });
		await lume.commands.execute("lume.tab.new");
	}
	lume.views.handle(CALLS.newTerminal, async (args) => {
		await newTerminal(text(args, "name"));
	});
	lume.views.handle(CALLS.newSession, async (args) => {
		const name = text(args, "name");
		if (told.agents === null) {
			await newTerminal(name);
			return;
		}
		const workspace = told.workspaces.find((one) => one.name === name);
		if (!workspace?.current) await lume.commands.execute("lume.workspace.switch", { name });
		await lume.services.call(AGENTS.plugin, AGENTS.start, {
			job: "sessions",
			...typeof workspace?.root === "string" && workspace.root !== "" ? { cwd: workspace.root } : {}
		});
	});
	lume.views.handle(CALLS.pin, async (args) => {
		const key = text(args, "key");
		pinned = args?.["on"] === true ? [...pinned.filter((one) => one !== key), key] : pinned.filter((one) => one !== key);
		await lume.kv.set(PINNED_KEY, pinned);
		publish();
	});
	lume.commands.register("toggle", async () => {
		await lume.commands.execute("lume.panel.toggle", { panel: PANEL });
	});
})();

//# sourceMappingURL=host.js.map