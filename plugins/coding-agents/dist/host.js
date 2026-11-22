(function() {
	// src/host/agents.ts
	/**
	* The agents built in. An agent's terminal program is what the user installed; the
	* program that speaks the protocol is either the same one with an argument, or a small
	* program installed beside it. All of it can be changed in the settings.
	*/
	var BUILT_IN = [
		{
			id: "claude",
			label: "Claude Code",
			tui: {
				program: "claude",
				args: []
			},
			acp: {
				program: "claude-agent-acp",
				args: []
			},
			acpFallbacks: ["claude-code-acp"],
			resume: ["--resume", "{session}"],
			install: "npm install -g @agentclientprotocol/claude-agent-acp"
		},
		{
			id: "codex",
			label: "Codex",
			tui: {
				program: "codex",
				args: []
			},
			acp: {
				program: "codex-acp",
				args: []
			},
			resume: ["resume", "{session}"],
			install: "npm install -g @agentclientprotocol/codex-acp"
		},
		{
			id: "pi",
			label: "Pi",
			tui: {
				program: "pi",
				args: []
			},
			acp: {
				program: "pi-acp",
				args: []
			},
			resume: ["--session", "{session}"],
			install: "npm install -g pi-acp"
		},
		{
			id: "gemini",
			label: "Gemini CLI",
			tui: {
				program: "gemini",
				args: []
			},
			acp: {
				program: "gemini",
				args: ["--acp"]
			},
			resume: ["--resume", "{session}"]
		},
		{
			id: "opencode",
			label: "OpenCode",
			tui: {
				program: "opencode",
				args: []
			},
			acp: {
				program: "opencode",
				args: ["acp"]
			},
			resume: ["--session", "{session}"]
		},
		{
			id: "antigravity",
			label: "Antigravity",
			tui: {
				program: "agy",
				args: []
			},
			acp: {
				program: "agy",
				args: ["acp"]
			},
			resume: []
		},
		{
			id: "copilot",
			label: "GitHub Copilot",
			tui: {
				program: "copilot",
				args: []
			},
			acp: {
				program: "copilot",
				args: ["--acp"]
			},
			resume: ["--resume", "{session}"]
		},
		{
			id: "cursor",
			label: "Cursor",
			tui: {
				program: "cursor-agent",
				args: []
			},
			acp: {
				program: "cursor-agent",
				args: ["acp"]
			},
			resume: ["--resume", "{session}"]
		},
		{
			id: "goose",
			label: "Goose",
			tui: {
				program: "goose",
				args: ["session"]
			},
			acp: {
				program: "goose",
				args: ["acp"]
			},
			resume: []
		},
		{
			id: "qwen",
			label: "Qwen Code",
			tui: {
				program: "qwen",
				args: []
			},
			acp: {
				program: "qwen",
				args: ["--acp"]
			},
			resume: []
		}
	];
	/** The programs the plugin's manifest lets it run without asking the user again. */
	var GRANTED = [...new Set(BUILT_IN.flatMap((agent) => [
		agent.tui.program,
		agent.acp?.program ?? "",
		...agent.acpFallbacks ?? []
	]))].filter((name) => name !== "");
	/** A program's name without its folder and its ending: `C:\x\Claude.EXE` is `claude`. */
	function plain(program) {
		return (program.replace(/\\/g, "/").split("/").pop() ?? program).replace(/\.(exe|cmd|bat|ps1|sh|js|mjs)$/i, "").toLowerCase();
	}
	/** Whether a program is named as the application takes it: a name alone, never a path. */
	function validProgram(name) {
		return /^[A-Za-z0-9._+-]{1,64}$/.test(name);
	}
	function withOverride(agent, override) {
		if (!override) return agent;
		return {
			...agent,
			...override.tui ? { tui: override.tui } : {},
			...override.acp !== void 0 ? { acp: override.acp } : {},
			...override.resume ? { resume: override.resume } : {},
			...override.env ? { env: override.env } : {}
		};
	}
	/** Every agent, built in and added, as the user set it up. */
	function agentsOf(config) {
		const built = BUILT_IN.map((agent) => withOverride(agent, config.agents[agent.id]));
		const ids = new Set(built.map((agent) => agent.id));
		const custom = config.custom.filter((agent) => !ids.has(agent.id)).map((agent) => ({
			...agent,
			custom: true
		}));
		return [...built, ...custom];
	}
	/** Whether an agent is turned on, for the user and then for the workspace. */
	function enabled(config, workspace, id) {
		const here = config.workspaces[workspace]?.enabled?.[id];
		if (here !== void 0) return here;
		return config.agents[id]?.enabled !== false;
	}
	/** The key a workspace's own choices are kept under: its root folder, or its name. */
	function workspaceKey(workspace) {
		const root = workspace.root?.trim();
		if (root) return root.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
		return `name:${workspace.name}`;
	}
	/** The defaults in force in a workspace: its own, over the user's. */
	function defaultsFor(config, workspace) {
		const own = config.workspaces[workspace]?.defaults ?? {};
		return {
			...config.defaults,
			...own
		};
	}
	/**
	* What a new conversation uses in a workspace. A profile, if one is the default and its
	* agent can be used, decides the agent; else the default agent; else the first agent
	* that is turned on and, where that is known, found on the machine.
	*/
	function resolve(config, workspace, fallbackView, found) {
		const defaults = defaultsFor(config, workspace);
		const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
		const byId = (id) => agents.find((agent) => agent.id === id) ?? null;
		const profile = config.profiles.find((one) => one.id === defaults.profile) ?? null;
		const fromProfile = profile ? byId(profile.agent) : null;
		if (profile && fromProfile) return {
			agent: fromProfile,
			profile,
			view: profile.view ?? defaults.view ?? fallbackView
		};
		const chosen = byId(defaults.agent);
		const view = defaults.view ?? fallbackView;
		if (chosen) return {
			agent: chosen,
			profile: null,
			view
		};
		return {
			agent: (found ? agents.find(found) : void 0) ?? agents[0] ?? null,
			profile: null,
			view
		};
	}
	/** The arguments a terminal program is started with, to go on with a conversation or not. */
	function tuiArgs(agent, session) {
		const args = [...agent.tui.args];
		if (session && agent.resume.length > 0 && /^[A-Za-z0-9._:-]{1,128}$/.test(session)) args.push(...agent.resume.map((part) => part.replace("{session}", session)));
		return args;
	}
	/** Whether an agent's terminal program can go on with a conversation by its id. */
	function canResume(agent) {
		return agent.resume.some((part) => part.includes("{session}"));
	}
	/** A command as one line, for a field, and back. Arguments with spaces are quoted. */
	function commandLine(command) {
		if (!command) return "";
		return [command.program, ...command.args].map((part) => /[\s"]/.test(part) || part === "" ? `"${part.replace(/"/g, "\\\"")}"` : part).join(" ");
	}
	function isCommand(value) {
		const command = value;
		return typeof command === "object" && command !== null && typeof command.program === "string" && validProgram(command.program) && Array.isArray(command.args) && command.args.every((arg) => typeof arg === "string");
	}
	function strings(value) {
		return Array.isArray(value) ? value.filter((one) => typeof one === "string") : [];
	}
	/** The most variables kept for one agent, and the most of one's value. */
	var ENV_MAX = 32;
	var ENV_VALUE_MAX = 2e3;
	/**
	* The variables an agent's programs are given, from whatever was stored: names as a
	* shell takes them, and nothing if none is left.
	*/
	function cleanEnv(value) {
		if (typeof value !== "object" || value === null || Array.isArray(value)) return void 0;
		const env = {};
		let kept = 0;
		for (const [name, text] of Object.entries(value)) {
			if (kept >= ENV_MAX) break;
			if (typeof text !== "string" || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
			env[name] = text.slice(0, ENV_VALUE_MAX);
			kept += 1;
		}
		return kept > 0 ? env : void 0;
	}
	function viewKind(value) {
		return value === "ui" || value === "terminal" ? value : void 0;
	}
	function defaultsOf(value) {
		const given = typeof value === "object" && value !== null ? value : {};
		const view = viewKind(given["view"]);
		return {
			...typeof given["agent"] === "string" ? { agent: given["agent"] } : {},
			...typeof given["profile"] === "string" ? { profile: given["profile"] } : {},
			...view ? { view } : {}
		};
	}
	var ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
	/**
	* A configuration as it is kept, from whatever was stored or sent: everything that is
	* not what it should be is left out, so that what is read back can be trusted.
	*/
	function cleanConfig(value) {
		const given = typeof value === "object" && value !== null ? value : {};
		const agents = {};
		for (const [id, raw] of Object.entries(given["agents"] ?? {})) {
			if (!BUILT_IN.some((agent) => agent.id === id) || typeof raw !== "object" || raw === null) continue;
			const override = raw;
			const env = cleanEnv(override["env"]);
			agents[id] = {
				...env ? { env } : {},
				...typeof override["enabled"] === "boolean" ? { enabled: override["enabled"] } : {},
				...isCommand(override["tui"]) ? { tui: override["tui"] } : {},
				...override["acp"] === null ? { acp: null } : isCommand(override["acp"]) ? { acp: override["acp"] } : {},
				...Array.isArray(override["resume"]) ? { resume: strings(override["resume"]) } : {}
			};
		}
		const custom = [];
		for (const raw of Array.isArray(given["custom"]) ? given["custom"] : []) {
			const agent = raw;
			if (typeof agent !== "object" || agent === null) continue;
			const id = agent["id"];
			if (typeof id !== "string" || !ID.test(id) || BUILT_IN.some((one) => one.id === id)) continue;
			if (custom.some((one) => one.id === id) || !isCommand(agent["tui"])) continue;
			const env = cleanEnv(agent["env"]);
			custom.push({
				...env ? { env } : {},
				id,
				label: typeof agent["label"] === "string" && agent["label"].trim() !== "" ? agent["label"].slice(0, 60) : id,
				tui: agent["tui"],
				acp: isCommand(agent["acp"]) ? agent["acp"] : null,
				resume: strings(agent["resume"]),
				custom: true
			});
		}
		const profiles = [];
		for (const raw of Array.isArray(given["profiles"]) ? given["profiles"] : []) {
			const profile = raw;
			if (typeof profile !== "object" || profile === null) continue;
			const { id, name, agent } = profile;
			if (typeof id !== "string" || !ID.test(id) || profiles.some((one) => one.id === id)) continue;
			if (typeof name !== "string" || name.trim() === "" || typeof agent !== "string") continue;
			const view = viewKind(profile["view"]);
			profiles.push({
				id,
				name: name.slice(0, 60),
				agent,
				...typeof profile["model"] === "string" && profile["model"] !== "" ? { model: profile["model"] } : {},
				...typeof profile["mode"] === "string" && profile["mode"] !== "" ? { mode: profile["mode"] } : {},
				...view ? { view } : {},
				...typeof profile["notes"] === "string" && profile["notes"] !== "" ? { notes: profile["notes"].slice(0, 500) } : {}
			});
		}
		const workspaces = {};
		for (const [key, raw] of Object.entries(given["workspaces"] ?? {})) {
			if (typeof raw !== "object" || raw === null) continue;
			const workspace = raw;
			const on = {};
			for (const [id, value] of Object.entries(workspace["enabled"] ?? {})) if (typeof value === "boolean") on[id] = value;
			const defaults = defaultsOf(workspace["defaults"]);
			if (Object.keys(defaults).length === 0 && Object.keys(on).length === 0) continue;
			workspaces[key] = {
				...Object.keys(defaults).length > 0 ? { defaults } : {},
				...Object.keys(on).length > 0 ? { enabled: on } : {}
			};
		}
		return {
			agents,
			custom,
			profiles,
			defaults: defaultsOf(given["defaults"]),
			workspaces
		};
	}
	// src/shared.ts
	/**
	* What the plugin's code and its views share: the names they call each other by, the
	* shape of a conversation as it is shown, the settings, and the plugin's own kinds of
	* failure.
	*/
	/** The plugin's views, by the names its manifest gives them. */
	var VIEWS = {
		chat: "chat",
		settings: "settings"
	};
	/** The calls a view makes of the plugin's code. */
	var CALLS = {
		/** A chat view starts or comes back: gives the whole conversation as it stands. */
		open: "chat.open",
		send: "chat.send",
		cancel: "chat.cancel",
		/** Answers an agent's question about a tool it wants to use. */
		permit: "chat.permit",
		setMode: "chat.set-mode",
		setModel: "chat.set-model",
		setEffort: "chat.set-effort",
		/** Sets one of the agent's other options, by its id. */
		setOption: "chat.set-option",
		/** Signs in to the agent by one of the ways it named. */
		signIn: "chat.sign-in",
		/** Starts over with another agent or profile in the same view. */
		choose: "chat.choose",
		/** Starts the conversation again from nothing. */
		restart: "chat.restart",
		toTerminal: "chat.to-terminal",
		files: "files.search",
		copy: "copy",
		openPath: "open",
		openSettings: "settings.open",
		settingsGet: "settings.get",
		settingsSet: "settings.set",
		/** Asks to be allowed to run the program of an agent the user added. */
		allow: "settings.allow"
	};
	/** The events the plugin's code sends its views. */
	var EVENTS = {
		/** Changes to one conversation, in order. */
		chat: "chat",
		/** The settings changed, or which agents were found. */
		settings: "settings"
	};
	/** The plugin's own kinds of failure, as a view finds them on the error it catches. */
	var ERRORS = {
		/** The agent's program, or the program that speaks for it, is not on this machine. */
		notInstalled: "agents.not-installed",
		/** The plugin may not run that program yet. */
		notAllowed: "agents.not-allowed",
		/** The agent said something that is not the protocol, or stopped. */
		protocol: "agents.protocol",
		/** A turn is under way. */
		busy: "agents.busy",
		noSession: "agents.no-session",
		/** No coding agent runs in that pane. */
		notRunning: "agents.not-running",
		noFolder: "agents.no-folder",
		/** The agent wants the user to sign in to it first. */
		signIn: "agents.sign-in",
		unknown: "agents.unknown"
	};
	// src/host/rpc.ts
	/** A request the other side refused, or that went unanswered because the link ended. */
	var RpcFailure = class extends Error {
		code;
		data;
		constructor(error) {
			super(error.message);
			this.name = "RpcFailure";
			this.code = error.code;
			this.data = error.data;
		}
	};
	/** The link ended before the answer came. */
	var CLOSED = -32e3;
	var METHOD_NOT_FOUND = -32601;
	var INTERNAL = -32603;
	var RpcPeer = class {
		write;
		handlers;
		next = 1;
		waiting = /* @__PURE__ */ new Map();
		closed = null;
		constructor(write, handlers) {
			this.write = write;
			this.handlers = handlers;
		}
		/** Asks the other side for something and waits for its answer. */
		request(method, params) {
			if (this.closed) return Promise.reject(this.closed);
			const id = this.next;
			this.next += 1;
			return new Promise((resolve, reject) => {
				this.waiting.set(id, {
					resolve,
					reject
				});
				this.send({
					jsonrpc: "2.0",
					id,
					method,
					...params === void 0 ? {} : { params }
				});
			});
		}
		/** Tells the other side something, with no answer expected. */
		notify(method, params) {
			if (this.closed) return;
			this.send({
				jsonrpc: "2.0",
				method,
				...params === void 0 ? {} : { params }
			});
		}
		/** Takes one line that arrived. */
		feed(line) {
			const text = line.trim();
			if (text === "") return;
			let message;
			try {
				message = JSON.parse(text);
			} catch {
				this.handlers.stray?.(line);
				return;
			}
			if (typeof message !== "object" || message === null || Array.isArray(message)) {
				this.handlers.stray?.(line);
				return;
			}
			const { id, method, params, result, error } = message;
			if (typeof method === "string") {
				if (id === void 0 || id === null) {
					try {
						this.handlers.notification(method, params);
					} catch {}
					return;
				}
				this.handlers.request(method, params).then((value) => this.send({
					jsonrpc: "2.0",
					id,
					result: value ?? null
				}), (thrown) => {
					const failure = thrown instanceof RpcFailure ? {
						code: thrown.code,
						message: thrown.message
					} : {
						code: INTERNAL,
						message: thrown instanceof Error ? thrown.message : String(thrown)
					};
					this.send({
						jsonrpc: "2.0",
						id,
						error: failure
					});
				});
				return;
			}
			if (id === void 0 || id === null) {
				this.handlers.stray?.(line);
				return;
			}
			const waiting = this.waiting.get(id);
			if (!waiting) return;
			this.waiting.delete(id);
			if (error && typeof error === "object") waiting.reject(new RpcFailure({
				code: typeof error.code === "number" ? error.code : INTERNAL,
				message: typeof error.message === "string" ? error.message : "the request failed",
				data: error.data
			}));
			else waiting.resolve(result);
		}
		/** The link ended: every request still waiting fails, and nothing more is sent. */
		close(reason) {
			if (this.closed) return;
			this.closed = new RpcFailure({
				code: CLOSED,
				message: reason
			});
			for (const waiting of this.waiting.values()) waiting.reject(this.closed);
			this.waiting.clear();
		}
		get ended() {
			return this.closed !== null;
		}
		send(message) {
			if (this.closed) return;
			try {
				this.write(JSON.stringify(message));
			} catch (error) {
				this.close(error instanceof Error ? error.message : String(error));
			}
		}
	};
	/** The error a request for something this side does not offer is answered with. */
	function unsupported(method) {
		return new RpcFailure({
			code: METHOD_NOT_FOUND,
			message: `${method} is not offered`
		});
	}
	var CAPABILITIES = {
		fs: {
			readTextFile: false,
			writeTextFile: false
		},
		terminal: false,
		auth: { terminal: true },
		session: { configOptions: { boolean: {} } }
	};
	var AcpClient = class {
		rpc;
		info = null;
		constructor(write, listener) {
			this.rpc = new RpcPeer(write, {
				request: async (method, params) => {
					if (method === "session/request_permission") return { outcome: await listener.permission(params) };
					throw unsupported(method);
				},
				notification: (method, params) => {
					if (method !== "session/update") return;
					const told = params;
					if (typeof told?.sessionId !== "string" || typeof told.update !== "object" || told.update === null) return;
					listener.update(told.sessionId, told.update);
				},
				...listener.stray ? { stray: listener.stray } : {}
			});
		}
		/** Takes one line the agent wrote. */
		feed(line) {
			this.rpc.feed(line);
		}
		close(reason) {
			this.rpc.close(reason);
		}
		async initialize(client) {
			const params = {
				protocolVersion: 1,
				clientCapabilities: CAPABILITIES,
				clientInfo: client
			};
			const answer = await this.rpc.request("initialize", params);
			if (typeof answer?.protocolVersion !== "number" || answer.protocolVersion !== 1) throw new RpcFailure({
				code: -32600,
				message: `the agent speaks version ${String(answer?.protocolVersion)} of the protocol, and this plugin version 1`
			});
			this.info = answer;
			return answer;
		}
		get canLoad() {
			return this.info?.agentCapabilities?.loadSession === true;
		}
		get canList() {
			const list = this.info?.agentCapabilities?.sessionCapabilities?.list;
			return list !== void 0 && list !== null;
		}
		/** Whether a session can be gone on with without the agent giving it all again. */
		get canResume() {
			const resume = this.info?.agentCapabilities?.sessionCapabilities?.resume;
			return resume !== void 0 && resume !== null;
		}
		get canClose() {
			const close = this.info?.agentCapabilities?.sessionCapabilities?.close;
			return close !== void 0 && close !== null;
		}
		/** The ways to sign in the agent named. */
		get authMethods() {
			const methods = this.info?.authMethods;
			return Array.isArray(methods) ? methods.filter((method) => method && typeof method.id === "string" && typeof method.name === "string") : [];
		}
		get takesImages() {
			return this.info?.agentCapabilities?.promptCapabilities?.image === true;
		}
		get takesResources() {
			return this.info?.agentCapabilities?.promptCapabilities?.embeddedContext === true;
		}
		/** Signs in by a way the agent does itself. Never asked for a way of type `terminal`. */
		async authenticate(method) {
			const params = { methodId: method };
			await this.rpc.request("authenticate", params);
		}
		newSession(cwd) {
			const params = {
				cwd,
				mcpServers: []
			};
			return this.rpc.request("session/new", params);
		}
		/** Goes on with a session; the agent sends what was said in it as updates first. */
		async loadSession(session, cwd) {
			const params = {
				sessionId: session,
				cwd,
				mcpServers: []
			};
			return await this.rpc.request("session/load", params) ?? {};
		}
		/** Goes on with a session as it stands: the agent sends nothing of what was said. */
		async resumeSession(session, cwd) {
			const params = {
				sessionId: session,
				cwd,
				mcpServers: []
			};
			return await this.rpc.request("session/resume", params) ?? {};
		}
		/** Has the agent let go of a session. One it no longer knows is closed already. */
		async closeSession(session) {
			const params = { sessionId: session };
			try {
				await this.rpc.request("session/close", params);
			} catch (error) {
				if (!(error instanceof RpcFailure && error.code === -32002)) throw error;
			}
		}
		/** The sessions the agent knows of in a folder, latest first. */
		async listSessions(cwd) {
			const params = { cwd };
			const answer = await this.rpc.request("session/list", params);
			return [...Array.isArray(answer?.sessions) ? answer.sessions : []].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));
		}
		async prompt(session, prompt) {
			const params = {
				sessionId: session,
				prompt
			};
			return (await this.rpc.request("session/prompt", params))?.stopReason ?? "end_turn";
		}
		cancel(session) {
			this.rpc.notify("session/cancel", { sessionId: session });
		}
		setMode(session, mode) {
			const params = {
				sessionId: session,
				modeId: mode
			};
			return this.rpc.request("session/set_mode", params);
		}
		setModel(session, model) {
			return this.rpc.request("session/set_model", {
				sessionId: session,
				modelId: model
			});
		}
		/** Sets one of the agent's options; the answer is all of them as they then stand. */
		async setConfig(session, option, value) {
			const params = typeof value === "boolean" ? {
				sessionId: session,
				configId: option,
				type: "boolean",
				value
			} : {
				sessionId: session,
				configId: option,
				value
			};
			const answer = await this.rpc.request("session/set_config_option", params);
			return Array.isArray(answer?.configOptions) ? answer.configOptions : null;
		}
	};
	/** The values of a choice an agent offers, groups flattened. */
	function valuesOf(option) {
		const values = [];
		for (const entry of option.options ?? []) if ("options" in entry && Array.isArray(entry.options)) values.push(...entry.options);
		else if ("value" in entry) values.push(entry);
		return values;
	}
	// src/host/conversation.ts
	var KINDS = [
		"read",
		"edit",
		"delete",
		"move",
		"search",
		"execute",
		"think",
		"fetch",
		"switch_mode",
		"other"
	];
	/** The most of one tool's text that is kept; the rest is cut, and said to be. */
	var PART_MAX = 2e5;
	/** The most of what a tool was given that is kept to show. */
	var INPUT_MAX = 4e3;
	function kindOf(kind) {
		return KINDS.includes(kind) ? kind : "other";
	}
	function statusOf(status) {
		if (status === "in_progress") return "run";
		if (status === "completed") return "ok";
		if (status === "failed") return "fail";
		return "pending";
	}
	function cut(text, max) {
		return text.length > max ? `${text.slice(0, max)}\n… ${text.length - max} more characters not shown` : text;
	}
	/** The most of a choice's description that a menu shows. */
	var ABOUT_MAX = 140;
	/** What a menu says under a choice: the first line of what the agent says of it, kept short. */
	function brief(text) {
		if (typeof text !== "string") return "";
		const line = text.trim().split(/\r?\n/)[0] ?? "";
		return line.length > ABOUT_MAX ? `${line.slice(0, 139).trimEnd()}…` : line;
	}
	/** What a content block says, as Markdown. */
	function textOf(content) {
		if (!content || typeof content !== "object") return "";
		switch (content.type) {
			case "text": return typeof content.text === "string" ? content.text : "";
			case "resource_link": return `[${content.title ?? content.name ?? content.uri}](${content.uri})`;
			case "resource":
				if (!content.resource) return "";
				return "text" in content.resource && typeof content.resource.text === "string" ? content.resource.text : content.resource.uri ?? "";
			case "image": return "*(an image)*";
			case "audio": return "*(a recording)*";
			default: return "";
		}
	}
	function partsOf(content) {
		const parts = [];
		for (const piece of content ?? []) {
			if (!piece || typeof piece !== "object") continue;
			if (piece.type === "diff" && typeof piece.path === "string" && typeof piece.newText === "string") parts.push({
				p: "diff",
				path: piece.path,
				oldText: typeof piece.oldText === "string" ? cut(piece.oldText, PART_MAX) : null,
				newText: cut(piece.newText, PART_MAX)
			});
			else if (piece.type === "terminal" && typeof piece.terminalId === "string") parts.push({
				p: "terminal",
				id: piece.terminalId
			});
			else if (piece.type === "content" && piece.content) {
				const inner = piece.content;
				if (inner.type === "image" && typeof inner.data === "string") parts.push({
					p: "image",
					data: inner.data,
					mime: inner.mimeType
				});
				else {
					const text = textOf(inner);
					if (text !== "") parts.push({
						p: "text",
						text: cut(text, PART_MAX)
					});
				}
			}
		}
		return parts;
	}
	function inputOf(raw) {
		if (raw === void 0 || raw === null) return void 0;
		if (typeof raw === "string") return cut(raw, INPUT_MAX);
		try {
			const text = JSON.stringify(raw, null, 2);
			return text === "{}" ? void 0 : cut(text, INPUT_MAX);
		} catch {
			return;
		}
	}
	function locationsOf(locations) {
		return (locations ?? []).filter((place) => place && typeof place.path === "string").map((place) => typeof place.line === "number" ? {
			path: place.path,
			line: place.line
		} : { path: place.path });
	}
	var Conversation = class {
		blocks = [];
		offer = {
			modes: [],
			models: [],
			efforts: [],
			options: [],
			commands: []
		};
		sources = {};
		/** Whether what the agent offers changed since it was last asked. */
		offerChanged = false;
		ops = [];
		serial = 0;
		/** The block still being written, of each kind that is written in pieces. */
		writing = null;
		started = /* @__PURE__ */ new Map();
		constructor(blocks = []) {
			this.blocks = blocks.map((block) => settled(block));
			for (const block of this.blocks) {
				const number = Number(/^b(\d+)$/.exec(block.id)?.[1] ?? 0);
				if (number > this.serial) this.serial = number;
			}
		}
		/** The changes since the last time this was asked, with runs of text joined. */
		drain() {
			const out = [];
			for (const op of this.ops) {
				const last = out[out.length - 1];
				if (op.o === "append" && last?.o === "append" && last.id === op.id) out[out.length - 1] = {
					o: "append",
					id: op.id,
					text: last.text + op.text
				};
				else out.push(op);
			}
			this.ops = [];
			return out;
		}
		get pending() {
			return this.ops.length > 0;
		}
		/** Forgets everything shown, as when the agent gives the conversation again. */
		reset() {
			this.blocks = [];
			this.writing = null;
			this.started.clear();
			this.ops.push({ o: "reset" });
		}
		/** Shows these blocks in place of whatever is shown: a copy that was kept. */
		restore(blocks) {
			this.reset();
			for (const block of blocks) this.put(settled(block));
			for (const block of blocks) {
				const number = Number(/^b(\d+)$/.exec(block.id)?.[1] ?? 0);
				if (number > this.serial) this.serial = number;
			}
		}
		user(text, atts, now) {
			this.finish(now);
			this.put({
				id: this.id(),
				t: "user",
				text,
				...atts && atts.length > 0 ? { atts } : {}
			});
		}
		note(text, tone = "info", now = 0) {
			this.finish(now);
			const last = this.blocks[this.blocks.length - 1];
			if (last?.t === "note" && last.text === text) return;
			this.put({
				id: this.id(),
				t: "note",
				text,
				tone
			});
		}
		/** What the agent offers when a session opens. */
		setup(setup) {
			if (setup.modes && Array.isArray(setup.modes.availableModes)) {
				this.offer.modes = setup.modes.availableModes.map((mode) => ({
					id: mode.id,
					name: mode.name,
					...mode.description ? { description: mode.description } : {}
				}));
				this.offer.mode = setup.modes.currentModeId;
				delete this.sources.mode;
			}
			if (setup.models && Array.isArray(setup.models.availableModels)) {
				this.offer.models = setup.models.availableModels.map((model) => ({
					id: model.modelId,
					name: model.name,
					...model.description ? { description: model.description } : {}
				}));
				this.offer.model = setup.models.currentModelId;
				delete this.sources.model;
			}
			if (Array.isArray(setup.configOptions)) this.config(setup.configOptions);
			this.offerChanged = true;
		}
		/**
		* The agent's own options, all of them as they stand. The ones for the mode, the
		* model and the effort are shown as those; the rest are kept in the agent's order.
		*/
		config(options) {
			const others = [];
			for (const option of options) {
				if (!option || typeof option.id !== "string") continue;
				const about = brief(option.description);
				const described = {
					id: option.id,
					name: typeof option.name === "string" && option.name !== "" ? option.name : option.id,
					...about ? { description: about } : {},
					...typeof option.category === "string" && option.category !== "" ? { category: option.category } : {}
				};
				if (option.type === "boolean" && typeof option.currentValue === "boolean") {
					others.push({
						...described,
						type: "boolean",
						value: option.currentValue
					});
					continue;
				}
				if (option.type !== "select" || typeof option.currentValue !== "string") continue;
				const values = valuesOf(option).map((value) => {
					const said = brief(value.description);
					return {
						id: value.value,
						name: value.name,
						...said ? { description: said } : {}
					};
				});
				if (option.category === "mode") {
					this.offer.modes = values;
					this.offer.mode = option.currentValue;
					this.sources.mode = option.id;
				} else if (option.category === "model") {
					this.offer.models = values;
					this.offer.model = option.currentValue;
					this.sources.model = option.id;
				} else if (option.category === "thought_level") {
					this.offer.efforts = values;
					this.offer.effort = option.currentValue;
					this.sources.effort = option.id;
				} else others.push({
					...described,
					type: "select",
					value: option.currentValue,
					choices: values
				});
			}
			this.offer.options = others;
			this.offerChanged = true;
		}
		/** Takes one thing the agent said. */
		apply(update, now) {
			switch (update.sessionUpdate) {
				case "agent_message_chunk":
					this.write("text", textOf(update.content), now);
					return;
				case "agent_thought_chunk":
					this.write("think", textOf(update.content), now);
					return;
				case "user_message_chunk":
					this.write("user", textOf(update.content), now);
					return;
				case "tool_call":
				case "tool_call_update":
					this.tool(update, now);
					return;
				case "plan": {
					const entries = update.entries ?? [];
					this.finish(now);
					const block = {
						id: "plan",
						t: "plan",
						entries: entries.filter((entry) => entry && typeof entry.content === "string").map((entry) => ({
							content: entry.content,
							status: entry.status,
							...entry.priority ? { priority: entry.priority } : {}
						}))
					};
					this.put(block);
					return;
				}
				case "available_commands_update": {
					const commands = update.availableCommands;
					this.offer.commands = (Array.isArray(commands) ? commands : []).filter((command) => command && typeof command.name === "string").map((command) => ({
						name: command.name,
						...command.description ? { description: command.description } : {},
						...command.input?.hint ? { hint: command.input.hint } : {}
					}));
					this.offerChanged = true;
					return;
				}
				case "current_mode_update": {
					const mode = update.currentModeId;
					if (typeof mode === "string") {
						this.offer.mode = mode;
						this.offerChanged = true;
					}
					return;
				}
				case "config_option_update": {
					const options = update.configOptions;
					if (Array.isArray(options)) this.config(options);
					return;
				}
				case "session_info_update": {
					const title = update.title;
					if (typeof title === "string" && title.trim() !== "") {
						this.offer.title = title;
						this.offerChanged = true;
					}
					return;
				}
				case "usage_update": {
					const told = update;
					const usage = {};
					if (typeof told.used === "number") usage.used = told.used;
					if (typeof told.size === "number") usage.size = told.size;
					if (typeof told.cost?.amount === "number") usage.cost = `${told.cost.amount.toFixed(2)} ${typeof told.cost.currency === "string" ? told.cost.currency : ""}`.trim();
					this.offer.usage = usage;
					this.offerChanged = true;
					return;
				}
				default: return;
			}
		}
		/** A question of the agent's about a tool, as a block the user answers. */
		permission(request, now) {
			this.finish(now);
			const call = request.toolCall ?? { toolCallId: "" };
			const known = this.find(`t:${call.toolCallId}`);
			const tool = known?.t === "tool" ? known : null;
			const parts = call.content ? partsOf(call.content) : tool?.parts ?? [];
			const options = (request.options ?? []).filter((option) => option && typeof option.optionId === "string").map((option) => ({
				id: option.optionId,
				name: option.name ?? option.optionId,
				kind: option.kind ?? ""
			}));
			const id = this.id();
			this.put({
				id,
				t: "perm",
				title: call.title ?? tool?.title ?? "The agent asks to go on",
				kind: kindOf(call.kind ?? tool?.kind),
				parts,
				locations: call.locations ? locationsOf(call.locations) : tool?.locations ?? [],
				options
			});
			return id;
		}
		/** How a question was answered: with an option, or by the turn being stopped. */
		resolve(id, chosen) {
			const block = this.find(id);
			if (block?.t !== "perm" || block.chosen !== void 0 || block.cancelled) return;
			this.put(chosen === null ? {
				...block,
				cancelled: true
			} : {
				...block,
				chosen
			});
		}
		/** The questions nobody has answered yet. */
		open() {
			return this.blocks.filter((block) => block.t === "perm" && block.chosen === void 0 && !block.cancelled).map((block) => block.id);
		}
		/** The turn is over: nothing is being written any more, and nothing still runs. */
		endTurn(now, stopped) {
			this.finish(now);
			for (const block of this.blocks) if (block.t === "tool" && (block.status === "run" || block.status === "pending")) {
				const since = this.started.get(block.id);
				this.put({
					...block,
					status: stopped ? "fail" : "ok",
					...since !== void 0 ? { ms: Math.max(0, now - since) } : {}
				});
			}
			for (const id of this.open()) this.resolve(id, null);
			this.started.clear();
		}
		id() {
			this.serial += 1;
			return `b${this.serial}`;
		}
		find(id) {
			return this.blocks.find((block) => block.id === id);
		}
		put(block) {
			const at = this.blocks.findIndex((one) => one.id === block.id);
			if (at >= 0) this.blocks[at] = block;
			else this.blocks.push(block);
			this.ops.push({
				o: "block",
				block
			});
		}
		/** Ends the block that is being written, if one is. */
		finish(now) {
			const writing = this.writing;
			if (!writing) return;
			this.writing = null;
			const block = this.find(writing.id);
			if (!block) return;
			if (block.t === "text") this.put({
				id: block.id,
				t: "text",
				md: block.md
			});
			else if (block.t === "think") this.put({
				id: block.id,
				t: "think",
				text: block.text,
				ms: Math.max(0, now - writing.since)
			});
		}
		write(t, text, now) {
			if (text === "") return;
			if (this.writing?.t === t) {
				const id = this.writing.id;
				const at = this.blocks.findIndex((block) => block.id === id);
				const block = this.blocks[at];
				if (block?.t === "text") this.blocks[at] = {
					...block,
					md: block.md + text
				};
				else if (block?.t === "think") this.blocks[at] = {
					...block,
					text: block.text + text
				};
				else if (block?.t === "user") this.blocks[at] = {
					...block,
					text: block.text + text
				};
				this.ops.push({
					o: "append",
					id,
					text
				});
				return;
			}
			this.finish(now);
			const id = this.id();
			this.writing = {
				id,
				t,
				since: now
			};
			if (t === "text") this.put({
				id,
				t,
				md: text,
				streaming: true
			});
			else if (t === "think") this.put({
				id,
				t,
				text,
				streaming: true
			});
			else this.put({
				id,
				t,
				text
			});
		}
		tool(fields, now) {
			if (typeof fields.toolCallId !== "string" || fields.toolCallId === "") return;
			const id = `t:${fields.toolCallId}`;
			const before = this.find(id);
			const known = before?.t === "tool" ? before : null;
			if (!known) this.finish(now);
			const status = fields.status ? statusOf(fields.status) : known?.status ?? "pending";
			if (!this.started.has(id)) this.started.set(id, now);
			const done = status === "ok" || status === "fail";
			const since = this.started.get(id);
			const input = fields.rawInput !== void 0 ? inputOf(fields.rawInput) : known?.input;
			const ms = done && since !== void 0 ? Math.max(0, now - since) : known?.ms;
			this.put({
				id,
				t: "tool",
				title: (typeof fields.title === "string" && fields.title !== "" ? fields.title : known?.title) ?? "Tool",
				kind: fields.kind ? kindOf(fields.kind) : known?.kind ?? "other",
				status,
				locations: fields.locations ? locationsOf(fields.locations) : known?.locations ?? [],
				parts: fields.content ? partsOf(fields.content) : known?.parts ?? [],
				...ms !== void 0 ? { ms } : {},
				...input !== void 0 ? { input } : {}
			});
			if (done) this.started.delete(id);
		}
	};
	/** A block as it is once nothing is happening any more: kept, or read back. */
	function settled(block) {
		if (block.t === "text" && block.streaming) return {
			id: block.id,
			t: "text",
			md: block.md
		};
		if (block.t === "think" && block.streaming) return {
			id: block.id,
			t: "think",
			text: block.text,
			...block.ms !== void 0 ? { ms: block.ms } : {}
		};
		if (block.t === "tool" && (block.status === "run" || block.status === "pending")) return {
			...block,
			status: "fail"
		};
		if (block.t === "perm" && block.chosen === void 0 && !block.cancelled) return {
			...block,
			cancelled: true
		};
		return block;
	}
	// src/host/bytes.ts
	/**
	* Bytes into text, for what a program writes. A program's output is read as base64,
	* because a read may end in the middle of a character; the decoder here keeps the
	* unfinished end of one read for the next.
	*/
	var VALUES = (/* @__PURE__ */ new Int16Array(128)).fill(-1);
	{
		const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
		for (let index = 0; index < 64; index += 1) VALUES[alphabet.charCodeAt(index)] = index;
	}
	/** The bytes base64 text stands for. Anything that is not base64 is passed over. */
	function fromBase64(text) {
		let end = text.length;
		while (end > 0 && text.charCodeAt(end - 1) === 61) end -= 1;
		const out = new Uint8Array(Math.floor(end * 3 / 4));
		let buffer = 0;
		let bits = 0;
		let at = 0;
		for (let index = 0; index < end; index += 1) {
			const code = text.charCodeAt(index);
			const value = code < 128 ? VALUES[code] : -1;
			if (value < 0) continue;
			buffer = (buffer << 6 | value) & 16777215;
			bits += 6;
			if (bits >= 8) {
				bits -= 8;
				out[at] = buffer >> bits & 255;
				at += 1;
			}
		}
		return at === out.length ? out : out.subarray(0, at);
	}
	/** Turns UTF-8 bytes into text piece by piece, holding back a character cut in two. */
	var Utf8Decoder = class {
		held = [];
		/** The text of `bytes`, after what was held back; an unfinished end is held back. */
		decode(bytes) {
			let all;
			if (this.held.length > 0) {
				all = new Uint8Array(this.held.length + bytes.length);
				all.set(this.held, 0);
				all.set(bytes, this.held.length);
				this.held = [];
			} else all = bytes;
			let cut = all.length;
			for (let back = 1; back <= 3 && back <= all.length; back += 1) {
				const byte = all[all.length - back];
				if ((byte & 192) === 128) continue;
				if ((byte >= 240 ? 4 : byte >= 224 ? 3 : byte >= 192 ? 2 : 1) > back) cut = all.length - back;
				break;
			}
			for (let index = cut; index < all.length; index += 1) this.held.push(all[index]);
			const parts = [];
			let run = [];
			const flush = () => {
				if (run.length > 0) {
					parts.push(String.fromCharCode(...run));
					run = [];
				}
			};
			let index = 0;
			while (index < cut) {
				const first = all[index];
				let point;
				let length;
				if (first < 128) {
					point = first;
					length = 1;
				} else if (first >= 194 && first < 224) {
					point = first & 31;
					length = 2;
				} else if (first >= 224 && first < 240) {
					point = first & 15;
					length = 3;
				} else if (first >= 240 && first < 245) {
					point = first & 7;
					length = 4;
				} else {
					point = 65533;
					length = 1;
				}
				let good = index + length <= cut;
				for (let more = 1; good && more < length; more += 1) {
					const next = all[index + more];
					if ((next & 192) !== 128) good = false;
					else point = point << 6 | next & 63;
				}
				if (!good) {
					point = 65533;
					length = 1;
				}
				if (point >= 65536) {
					const rest = point - 65536;
					run.push(55296 + (rest >> 10), 56320 + (rest & 1023));
				} else run.push(point);
				if (run.length >= 4096) flush();
				index += length;
			}
			flush();
			return parts.join("");
		}
	};
	/** Splits text that comes in pieces into its lines; the unfinished last line waits. */
	var Lines = class {
		rest = "";
		push(text) {
			const lines = (this.rest + text).split("\n");
			this.rest = lines.pop() ?? "";
			return lines.map((line) => line.endsWith("\r") ? line.slice(0, -1) : line);
		}
	};
	// src/host/link.ts
	/** The most that is written to a program's input at once. */
	var WRITE_MAX = 48e3;
	/**
	* The most that is read of a program's output at once. Each piece is turned into text
	* here, a byte at a time, and a piece of the plugin's work may only take so long: an
	* agent that says a great deal at once is read in several.
	*/
	var READ_MAX = 4096;
	/** How long the agent is given to let go of its session before its program is ended. */
	var CLOSE_MS = 400;
	/**
	* Why a link was not made. `not_found`: none of the program's names is on the machine.
	* `denied`: the plugin may not run it. `failed`: it could not be started for another
	* reason. `greeting`: it ran, and did not answer as an agent does.
	*/
	var LinkFailure = class extends Error {
		kind;
		stderrTail;
		reason;
		constructor(kind, message, stderrTail = "", reason) {
			super(message);
			this.kind = kind;
			this.stderrTail = stderrTail;
			this.reason = reason;
			this.name = "LinkFailure";
		}
	};
	function codeOf$2(error) {
		return error instanceof lume.LumeError ? String(error.code) : "";
	}
	function messageOf$3(error) {
		return error instanceof Error ? error.message : String(error);
	}
	/** Reads a program's output to its end, as text. */
	async function pump(stream, take) {
		const decoder = new Utf8Decoder();
		try {
			for (;;) {
				const piece = await lume.streams.read(stream, {
					encoding: "base64",
					max: READ_MAX
				});
				if (piece === null) return;
				take(decoder.decode(fromBase64(piece)));
			}
		} catch {}
	}
	/**
	* Starts an agent's protocol program in a folder and greets it. `env` is added to the
	* program's environment.
	*/
	async function openLink(agent, cwd, env, on) {
		const command = agent.acp;
		if (!command) throw new LinkFailure("not_found", `${agent.label} has no program that speaks the protocol`);
		let spawned = null;
		let program = command.program;
		let denied = false;
		for (const name of [command.program, ...agent.acpFallbacks ?? []]) try {
			spawned = await lume.process.spawn(name, [...command.args], {
				cwd,
				...Object.keys(env).length > 0 ? { env: { ...env } } : {}
			});
			program = name;
			break;
		} catch (error) {
			const code = codeOf$2(error);
			if (code === "denied") denied = true;
			else if (code !== "not_found") throw new LinkFailure("failed", messageOf$3(error), "", error);
		}
		if (!spawned) throw new LinkFailure(denied ? "denied" : "not_found", `\`${command.program}\` could not be run`);
		const { process, stdin, stdout, stderr } = spawned;
		let writes = Promise.resolve();
		let tail = "";
		let greeted = false;
		let stopped = false;
		const kill = () => {
			lume.process.kill(process).catch(() => {});
		};
		const client = new AcpClient((line) => {
			const text = `${line}\n`;
			writes = writes.then(async () => {
				for (let at = 0; at < text.length; at += WRITE_MAX) await lume.streams.write(stdin, text.slice(at, at + WRITE_MAX));
			}).catch((error) => {
				if (!stopped) client.close(`it could not be written to: ${messageOf$3(error)}`);
			});
		}, {
			update: on.update,
			permission: on.permission
		});
		const lines = new Lines();
		pump(stdout, (text) => {
			for (const line of lines.push(text)) client.feed(line);
		});
		pump(stderr, (text) => {
			tail = (tail + text).slice(-1200);
		});
		const end = (code) => {
			client.close("the agent's program ended");
			if (greeted && !stopped) on.ended(code, tail.trim());
		};
		lume.process.wait(process).then((exit) => end(exit.code ?? null), () => end(null));
		on.spawned?.(() => {
			stopped = true;
			client.close("it was stopped before it answered");
			kill();
		});
		let init;
		try {
			init = await client.initialize({
				name: "lume",
				title: "Lume",
				version: lume.self.version
			});
		} catch (error) {
			const wasStopped = stopped;
			stopped = true;
			client.close("it did not answer as an agent does");
			if (!wasStopped) kill();
			throw new LinkFailure("greeting", messageOf$3(error), tail.trim(), error);
		}
		greeted = true;
		return {
			client,
			init,
			program,
			stderr: () => tail.trim(),
			stop: async (why, session) => {
				if (stopped) return;
				stopped = true;
				if (session !== void 0 && client.canClose && !client.rpc.ended) await Promise.race([client.closeSession(session).catch(() => {}), new Promise((resolve) => lume.timers.setTimeout(() => resolve(), CLOSE_MS))]);
				client.close(why);
				kill();
			}
		};
	}
	// src/host/signin.ts
	/**
	* Variables an agent's way of signing in is not let set: those that change which
	* program is found or what an interpreter loads as it starts, and where traffic goes
	* and which certificates are trusted.
	*/
	var UNSAFE = [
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
		/^(CURL_CA_BUNDLE|REQUESTS_CA_BUNDLE|GIT_SSL_CAINFO)$/
	];
	var NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;
	/** The variables of a way to sign in that are applied, and the names of those that are not. */
	function safeEnv(env) {
		const kept = {};
		const dropped = [];
		for (const [name, value] of Object.entries(env ?? {})) if (typeof value !== "string" || !NAME.test(name) || UNSAFE.some((one) => one.test(name.toUpperCase()))) dropped.push(name);
		else kept[name] = value;
		return {
			env: kept,
			dropped
		};
	}
	/**
	* Whether arguments reach a program as they are however it is started. On Windows a
	* program installed with npm is a batch file, which reads its arguments again as a
	* command line: only arguments that mean the same either way are passed on.
	*/
	function safeArgs(args) {
		return (args ?? []).every((arg) => typeof arg === "string" && /^[A-Za-z0-9._:/=@+-]{1,200}$/.test(arg));
	}
	function isTerminal(method) {
		return method.type === "terminal";
	}
	/** Whether a way to sign in is one the agent does itself when asked. */
	function byAgent(method) {
		return method.type === void 0 || method.type === null || method.type === "agent";
	}
	/** Whether a way to sign in can be offered: one the agent does, or a terminal one that is safe to run. */
	function usable(method) {
		return byAgent(method) || isTerminal(method) && safeArgs(method.args);
	}
	/** What a terminal way of signing in runs: the agent's own program, with what the way adds. */
	function signInCommand(program, base, method) {
		const args = safeArgs(method.args) ? [...method.args ?? []] : [];
		return {
			program,
			args: [...base, ...args],
			...safeEnv(method.env)
		};
	}
	/** The ways to sign in as a chat shows them. */
	function shownMethods(program, base, methods) {
		return methods.filter(usable).map((method) => {
			const description = typeof method.description === "string" && method.description !== "" ? method.description : void 0;
			if (!isTerminal(method)) return {
				id: method.id,
				name: method.name,
				kind: "agent",
				...description ? { description } : {}
			};
			const command = signInCommand(program, base, method);
			const names = Object.keys(command.env);
			return {
				id: method.id,
				name: method.name,
				kind: "terminal",
				...description ? { description } : {},
				runs: commandLine({
					program: command.program,
					args: command.args
				}),
				...names.length > 0 ? { sets: names } : {},
				...command.dropped.length > 0 ? { dropped: command.dropped } : {}
			};
		});
	}
	// src/host/opening.ts
	/**
	* Opening an agent's session for a conversation: going on with the one it had where the
	* agent can, a new one otherwise, and signing in on the way where the agent asks for it.
	* It is given the agent to ask and the conversation to fill, and calls nothing else.
	*/
	var SignIn = class extends Error {
		methods;
		failed;
		constructor(methods, failed) {
			super("the agent wants the user to sign in");
			this.methods = methods;
			this.failed = failed;
		}
	};
	function messageOf$2(error) {
		return error instanceof Error ? error.message : String(error);
	}
	async function openSession(client, want, host) {
		const { cwd } = want;
		const wantsSignIn = (error) => error instanceof RpcFailure && error.code === -32e3 && !client.rpc.ended;
		let signedIn = false;
		/** Asks the agent, signing in first if that is what it wants and it can be done unasked. */
		const ask = async (call) => {
			try {
				return await call();
			} catch (error) {
				if (!wantsSignIn(error)) throw error;
				const methods = client.authMethods;
				if (signedIn) throw new SignIn(methods, "The agent still asks to sign in.");
				const own = methods.filter(byAgent);
				const method = own.find((one) => one.id === want.signInWith) ?? (own.length === 1 ? own[0] : void 0);
				if (!method) throw new SignIn(methods);
				signedIn = true;
				try {
					await client.authenticate(method.id);
				} catch (failure) {
					throw new SignIn(methods, messageOf$2(failure));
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
			let setup = null;
			let how = "new";
			let note;
			let session = want.session;
			if (!session && want.fromTerminal && client.canList && client.canLoad) {
				session = (await ask(() => client.listSessions(cwd)))[0]?.sessionId;
				if (!session) note = "No earlier conversation of this agent was found in this folder, so this one is new.";
			} else if (!session && want.fromTerminal) note = `${want.label} cannot hand a conversation over from its terminal, so this one is new.`;
			const resumeFirst = had && !want.fromTerminal;
			let failed = "";
			const resume = async (id) => {
				host.session(id);
				try {
					return await ask(() => client.resumeSession(id, cwd));
				} catch (error) {
					if (!host.live()) throw error;
					host.session(error instanceof SignIn ? want.session : void 0);
					if (error instanceof SignIn) throw error;
					failed = messageOf$2(error);
					return null;
				}
			};
			const load = async (id) => {
				host.session(id);
				const copy = host.conv.blocks.slice();
				host.conv.reset();
				try {
					const given = await ask(() => client.loadSession(id, cwd));
					if (host.live()) host.conv.endTurn(host.now(), false);
					return given;
				} catch (error) {
					if (!host.live()) throw error;
					host.session(error instanceof SignIn ? want.session : void 0);
					host.conv.restore(copy);
					if (error instanceof SignIn) throw error;
					failed = messageOf$2(error);
					return null;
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
				if (setup === null) {
					if (failed !== "") note = `The earlier conversation could not be opened again (${failed}), so this one is new.`;
					else if (had) note = `${want.label} cannot go on with an earlier conversation. What is shown above is Lume's copy; the agent starts from here.`;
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
			return {
				kind: "ready",
				session,
				setup,
				how,
				...note !== void 0 ? { note } : {}
			};
		} catch (error) {
			if (error instanceof SignIn) return {
				kind: "sign-in",
				methods: error.methods,
				...error.failed !== void 0 ? { failed: error.failed } : {}
			};
			throw error;
		}
	}
	// src/host/chats.ts
	/**
	* The conversations that are open. Each has an agent's program running behind it,
	* spoken to over its input and output, and the views that show it; what the agent says
	* is turned into blocks and sent on to those views a few times a second.
	*
	* A conversation's blocks are kept in the plugin's data folder, so that it is there
	* again after a restart even with an agent that cannot give it again itself.
	*/
	/** How often changes are sent on to the views. */
	var FLUSH_MS = 40;
	/** How long a conversation's program is kept after its last view went. */
	var LINGER_MS = 2e4;
	/** How long after the last change a conversation is written to the data folder. */
	var SAVE_MS = 1500;
	/** The most of a conversation that is kept, as JSON. */
	var KEPT_MAX = 15e5;
	function fail$1(code, message, data) {
		throw new lume.LumeError(code, message, data);
	}
	function codeOf$1(error) {
		return error instanceof lume.LumeError ? String(error.code) : "";
	}
	function messageOf$1(error) {
		return error instanceof Error ? error.message : String(error);
	}
	function fileUri(path) {
		const slashed = path.replace(/\\/g, "/");
		return `file://${(slashed.startsWith("/") ? slashed : `/${slashed}`).split("/").map((part, index) => index === 1 && /^[A-Za-z]:$/.test(part) ? part : encodeURIComponent(part)).join("/")}`;
	}
	function join(root, path) {
		const sep = root.includes("\\") && !root.includes("/") ? "\\" : "/";
		return `${root.replace(/[\\/]+$/, "")}${sep}${path.replace(/^[\\/]+/, "").replace(/[\\/]/g, sep)}`;
	}
	var Chats = class {
		env;
		chats = /* @__PURE__ */ new Map();
		/** Which conversation each open view shows. */
		shown = /* @__PURE__ */ new Map();
		serial = 0;
		constructor(env) {
			this.env = env;
		}
		/** A view starts, or comes back: it is given its conversation whole. */
		async open(state, instance) {
			const wanted = typeof state?.chat === "string" && /^[a-z0-9]{6,24}$/.test(state.chat) ? state.chat : this.newId();
			let chat = this.chats.get(wanted);
			if (!chat) {
				chat = this.make(wanted);
				this.chats.set(wanted, chat);
				await this.restore(chat, state ?? {});
			} else if (state?.fromTerminal === true && !chat.running) {
				chat.fromTerminal = true;
				if (state.session) chat.session = state.session;
			}
			this.attach(chat, instance);
			if (chat.phase === "choose" && chat.agent) this.start(chat);
			return this.snapshot(chat);
		}
		/** A view went. Its conversation's program is kept a while, in case it comes back. */
		closed(instance) {
			const id = this.shown.get(instance);
			this.shown.delete(instance);
			const chat = id === void 0 ? void 0 : this.chats.get(id);
			if (!chat) return;
			chat.views.delete(instance);
			if (chat.views.size > 0) return;
			if (chat.lingerTimer !== null) lume.timers.clearTimeout(chat.lingerTimer);
			chat.lingerTimer = lume.timers.setTimeout(() => {
				chat.lingerTimer = null;
				if (chat.views.size > 0) return;
				this.save(chat).then(() => {
					this.stop(chat, "its view was closed");
					this.chats.delete(chat.id);
				});
			}, LINGER_MS);
		}
		of(instance) {
			const id = this.shown.get(instance);
			const chat = id === void 0 ? void 0 : this.chats.get(id);
			if (!chat) fail$1(ERRORS.noSession, "This view has no conversation yet.");
			return chat;
		}
		/** Every conversation's program is stopped and its blocks written, as the plugin stops. */
		shutdown() {
			for (const chat of this.chats.values()) {
				this.save(chat);
				this.stop(chat, "the plugin was stopped");
			}
		}
		async send(instance, args) {
			const chat = this.of(instance);
			const running = chat.running;
			if (chat.phase === "working") fail$1(ERRORS.busy, "The agent is still working on the last message.");
			if (!running || chat.phase !== "ready" || !chat.session) fail$1(ERRORS.notRunning, "The agent is not running.");
			const text = typeof args.text === "string" ? args.text : "";
			const atts = Array.isArray(args.atts) ? args.atts.slice(0, 20) : [];
			if (text.trim() === "" && atts.length === 0) return;
			const prompt = [];
			if (text !== "") prompt.push({
				type: "text",
				text
			});
			for (const att of atts) if (att.kind === "image" && typeof att.data === "string" && typeof att.mime === "string") {
				if (chat.images) prompt.push({
					type: "image",
					data: att.data,
					mimeType: att.mime
				});
			} else if (att.kind === "file" && typeof att.path === "string" && chat.cwd) prompt.push({
				type: "resource_link",
				uri: fileUri(join(chat.cwd, att.path)),
				name: att.path
			});
			const shownAtts = atts.map((att) => ({
				kind: att.kind,
				name: att.name,
				...att.path ? { path: att.path } : {},
				...att.meta ? { meta: att.meta } : {}
			}));
			const now = Date.now();
			chat.conv.user(text, shownAtts, now);
			chat.phase = "working";
			chat.since = now;
			this.touch(chat);
			const session = chat.session;
			const run = chat.run;
			running.client.prompt(session, prompt).then((reason) => {
				if (chat.run !== run) return;
				const at = Date.now();
				chat.conv.endTurn(at, reason === "cancelled");
				if (reason === "cancelled") chat.conv.note("Stopped.", "info", at);
				else if (reason === "max_tokens") chat.conv.note("The answer was cut off: it reached the model's limit.", "warn", at);
				else if (reason === "max_turn_requests") chat.conv.note("The agent stopped after as many steps as it takes in one turn.", "warn", at);
				else if (reason === "refusal") chat.conv.note("The agent declined to go on with this.", "warn", at);
				this.settle(chat);
			}, (error) => {
				if (chat.run !== run) return;
				const at = Date.now();
				chat.conv.endTurn(at, true);
				if (!(error instanceof RpcFailure && error.code === -32e3)) chat.conv.note(`The agent could not finish: ${messageOf$1(error)}`, "error", at);
				this.settle(chat);
			});
		}
		cancel(instance) {
			const chat = this.of(instance);
			if (chat.phase !== "working" || !chat.running || !chat.session) return;
			for (const [id, answer] of chat.answers) {
				answer({ outcome: "cancelled" });
				chat.conv.resolve(id, null);
			}
			chat.answers.clear();
			chat.running.client.cancel(chat.session);
			this.touch(chat);
		}
		permit(instance, block, option) {
			const chat = this.of(instance);
			const answer = chat.answers.get(block);
			if (!answer) fail$1(ERRORS.unknown, "That question is no longer open.");
			chat.answers.delete(block);
			answer({
				outcome: "selected",
				optionId: option
			});
			chat.conv.resolve(block, option);
			this.touch(chat);
		}
		async set(instance, what, value) {
			const chat = this.of(instance);
			const running = chat.running;
			if (!running || !chat.session) fail$1(ERRORS.notRunning, "The agent is not running.");
			const source = chat.conv.sources[what];
			try {
				if (source !== void 0) {
					const options = await running.client.setConfig(chat.session, source, value);
					if (options) chat.conv.config(options);
				} else if (what === "mode") await running.client.setMode(chat.session, value);
				else if (what === "model") await running.client.setModel(chat.session, value);
				else fail$1(ERRORS.unknown, "This agent has no such choice.");
			} catch (error) {
				if (error instanceof lume.LumeError) throw error;
				fail$1(ERRORS.protocol, `The agent did not take that: ${messageOf$1(error)}`);
			}
			chat.conv.offer[what] = value;
			chat.conv.offerChanged = true;
			this.touch(chat);
		}
		/** Another agent or profile for the view: the conversation starts over with it. */
		async choose(instance, agent, profile) {
			const chat = this.of(instance);
			const config = await this.env.config();
			const picked = config.profiles.find((one) => one.id === profile) ?? null;
			const wanted = picked?.agent ?? agent;
			const def = agentsOf(config).find((one) => one.id === wanted);
			if (!def) fail$1(ERRORS.unknown, "There is no such agent.");
			this.stop(chat, "another agent was chosen");
			chat.agent = def;
			chat.profile = picked;
			chat.signIn = null;
			chat.signInWith = void 0;
			chat.session = void 0;
			chat.fromTerminal = false;
			chat.conv = new Conversation();
			chat.conv.reset();
			chat.phase = "choose";
			chat.problem = void 0;
			this.touch(chat);
			this.start(chat);
		}
		/** The same agent again, from nothing or going on with what there was. */
		async restart(instance, fresh) {
			const chat = this.of(instance);
			if (!chat.agent) fail$1(ERRORS.unknown, "No agent was chosen.");
			this.again(chat, fresh, "the conversation was started again");
		}
		/** Sets one of the agent's own options that is not its mode, model or effort. */
		async setOption(instance, id, value) {
			const chat = this.of(instance);
			const running = chat.running;
			if (!running || !chat.session) fail$1(ERRORS.notRunning, "The agent is not running.");
			const option = chat.conv.offer.options.find((one) => one.id === id);
			if (!option) fail$1(ERRORS.unknown, "This agent has no such option.");
			if (!(option.type === "boolean" ? typeof value === "boolean" : typeof value === "string" && (option.choices ?? []).some((choice) => choice.id === value))) fail$1("invalid", `That is not a value ${option.name} takes.`);
			let options;
			try {
				options = await running.client.setConfig(chat.session, id, value);
			} catch (error) {
				fail$1(ERRORS.protocol, `The agent did not take that: ${messageOf$1(error)}`);
			}
			if (options) chat.conv.config(options);
			else {
				chat.conv.offer.options = chat.conv.offer.options.map((one) => one.id === id ? {
					...one,
					value
				} : one);
				chat.conv.offerChanged = true;
			}
			this.touch(chat);
		}
		/**
		* Signs in by one of the ways the agent named. A way the agent does itself starts the
		* conversation again and asks it there; one done in a terminal gives back what the
		* terminal is to run, and `signedIn` is told how that ended.
		*/
		async signIn(instance, id) {
			const chat = this.of(instance);
			const agent = chat.agent;
			const known = chat.signIn;
			const method = known?.methods.find((one) => one.id === id && usable(one));
			if (!agent?.acp || !known || !method) fail$1(ERRORS.unknown, "That way of signing in is not offered any more.");
			if (byAgent(method)) {
				const running = chat.running;
				if (running && chat.phase === "ready") {
					try {
						await running.client.authenticate(method.id);
					} catch (error) {
						fail$1(ERRORS.signIn, `Signing in did not work: ${messageOf$1(error)}`);
					}
					chat.conv.note("Signed in.", "info", Date.now());
					this.touch(chat);
					return null;
				}
				chat.signInWith = method.id;
				this.again(chat, false, "the user signs in");
				return null;
			}
			if (chat.phase === "working") fail$1(ERRORS.busy, "The agent is working. Stop it first, or wait.");
			if (!chat.cwd) fail$1(ERRORS.noFolder, "There is no folder to work in.");
			const command = signInCommand(known.program, agent.acp.args, method);
			return {
				chat: chat.id,
				cwd: chat.cwd,
				program: command.program,
				args: command.args,
				env: {
					...agent.env ?? {},
					...command.env
				},
				title: `${agent.label}: ${method.name}`.slice(0, 80)
			};
		}
		/** A terminal the user signed in from ended: with 0 the conversation starts again. */
		signedIn(id, code) {
			const chat = this.chats.get(id);
			if (!chat || chat.phase === "working" || chat.phase === "starting") return;
			if (code === 0) {
				this.again(chat, false, "the user signed in");
				return;
			}
			if (!chat.problem?.auth) {
				chat.conv.note("Signing in did not finish.", "warn", Date.now());
				this.touch(chat);
				return;
			}
			chat.problem = {
				...chat.problem,
				hint: `Signing in did not finish${code === null ? "" : `: its program ended with code ${code}`}. Try again, or sign in another way.`
			};
			this.touch(chat);
		}
		/**
		* Lets go of a conversation's program so that the agent's own terminal can take the
		* conversation over, and says what that needs.
		*/
		async release(instance) {
			const chat = this.of(instance);
			if (!chat.agent || !chat.cwd) fail$1(ERRORS.notRunning, "There is no agent to show in a terminal.");
			if (chat.phase === "working") fail$1(ERRORS.busy, "The agent is working. Stop it first, or wait.");
			await this.save(chat);
			this.stop(chat, "the conversation moved to a terminal");
			chat.phase = "choose";
			return {
				chat: chat.id,
				agent: chat.agent,
				cwd: chat.cwd,
				...chat.session && canResume(chat.agent) ? { session: chat.session } : {}
			};
		}
		/** Tells every chat view that what it may choose from changed. */
		async choicesChanged() {
			for (const chat of this.chats.values()) {
				chat.sent = "";
				this.touch(chat);
			}
		}
		newId() {
			this.serial += 1;
			return `c${Date.now().toString(36)}${this.serial.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
		}
		make(id) {
			return {
				id,
				agent: null,
				profile: null,
				cwd: void 0,
				session: void 0,
				fromTerminal: false,
				conv: new Conversation(),
				phase: "choose",
				problem: void 0,
				images: false,
				since: void 0,
				running: null,
				starting: null,
				run: 0,
				signIn: null,
				signInWith: void 0,
				views: /* @__PURE__ */ new Set(),
				answers: /* @__PURE__ */ new Map(),
				sent: "",
				flushTimer: null,
				lingerTimer: null,
				saveTimer: null,
				loaded: false
			};
		}
		attach(chat, instance) {
			const before = this.shown.get(instance);
			if (before !== void 0 && before !== chat.id) this.closed(instance);
			this.shown.set(instance, chat.id);
			chat.views.add(instance);
			if (chat.lingerTimer !== null) {
				lume.timers.clearTimeout(chat.lingerTimer);
				chat.lingerTimer = null;
			}
		}
		/** What was kept of a conversation, and what the view says of it, made one. */
		async restore(chat, state) {
			let kept = null;
			try {
				kept = JSON.parse(await lume.fs.read(this.file(chat.id)));
			} catch {
				kept = null;
			}
			const config = await this.env.config();
			const workspace = await this.env.workspace();
			const agents = agentsOf(config);
			const profile = config.profiles.find((one) => one.id === (state.profile ?? kept?.profile)) ?? null;
			const wanted = state.agent ?? kept?.agent ?? profile?.agent;
			chat.agent = agents.find((agent) => agent.id === wanted) ?? null;
			chat.profile = profile;
			chat.cwd = state.cwd ?? kept?.cwd ?? workspace.root ?? await this.env.folder();
			chat.session = state.session ?? kept?.session;
			chat.fromTerminal = state.fromTerminal === true;
			if (kept && Array.isArray(kept.blocks)) chat.conv = new Conversation(kept.blocks);
			if (kept?.title) chat.conv.offer.title = kept.title;
			chat.loaded = true;
		}
		file(id) {
			return `\${plugin-data}/chat-${id}.json`;
		}
		async save(chat) {
			if (chat.saveTimer !== null) {
				lume.timers.clearTimeout(chat.saveTimer);
				chat.saveTimer = null;
			}
			if (!chat.loaded || chat.conv.blocks.length === 0 && !chat.session) return;
			let blocks = chat.conv.blocks.map(settled);
			let text = "";
			for (;;) {
				const kept = {
					...chat.agent ? { agent: chat.agent.id } : {},
					...chat.profile ? { profile: chat.profile.id } : {},
					...chat.cwd ? { cwd: chat.cwd } : {},
					...chat.session ? { session: chat.session } : {},
					...chat.conv.offer.title ? { title: chat.conv.offer.title } : {},
					blocks
				};
				text = JSON.stringify(kept);
				if (text.length <= KEPT_MAX || blocks.length <= 4) break;
				blocks = blocks.slice(Math.ceil(blocks.length / 4));
			}
			try {
				await lume.fs.write(this.file(chat.id), text);
			} catch (error) {
				lume.log.warn(`a conversation could not be kept: ${messageOf$1(error)}`);
			}
		}
		async choices() {
			const config = await this.env.config();
			const workspace = await this.env.workspace();
			const agents = agentsOf(config).filter((agent) => enabled(config, workspace.key, agent.id));
			const found = await Promise.all(agents.map((agent) => this.env.found(agent)));
			return {
				agents: agents.map((agent, index) => ({
					id: agent.id,
					label: agent.label,
					found: found[index]
				})),
				profiles: config.profiles.filter((profile) => agents.some((agent) => agent.id === profile.agent))
			};
		}
		meta(chat) {
			const offer = chat.conv.offer;
			return {
				phase: chat.phase,
				...chat.agent ? { agent: {
					id: chat.agent.id,
					label: chat.agent.label,
					canTerminal: chat.agent.tui.program !== ""
				} } : {},
				...chat.cwd ? { cwd: chat.cwd } : {},
				...chat.session ? { session: chat.session } : {},
				...offer.title ? { title: offer.title } : {},
				modes: offer.modes,
				...offer.mode !== void 0 ? { mode: offer.mode } : {},
				models: offer.models,
				...offer.model !== void 0 ? { model: offer.model } : {},
				efforts: offer.efforts,
				...offer.effort !== void 0 ? { effort: offer.effort } : {},
				options: offer.options,
				...chat.running && chat.signIn && !chat.problem ? { signIn: chat.signIn.shown } : {},
				commands: offer.commands,
				...offer.usage ? { usage: offer.usage } : {},
				images: chat.images,
				...chat.problem ? { problem: chat.problem } : {},
				...chat.phase === "working" && chat.since !== void 0 ? { since: chat.since } : {}
			};
		}
		async snapshot(chat) {
			chat.conv.drain();
			chat.conv.offerChanged = false;
			const meta = this.meta(chat);
			chat.sent = JSON.stringify(meta);
			return {
				chat: chat.id,
				meta,
				blocks: chat.conv.blocks,
				choices: await this.choices(),
				prefs: await this.env.prefs()
			};
		}
		/** Something changed: the views are told shortly, and the conversation kept later. */
		touch(chat) {
			if (chat.flushTimer === null) chat.flushTimer = lume.timers.setTimeout(() => {
				chat.flushTimer = null;
				this.flush(chat);
			}, FLUSH_MS);
			if (chat.saveTimer !== null) lume.timers.clearTimeout(chat.saveTimer);
			chat.saveTimer = lume.timers.setTimeout(() => {
				chat.saveTimer = null;
				if (chat.phase !== "working") this.save(chat);
			}, SAVE_MS);
		}
		flush(chat) {
			const ops = chat.conv.drain();
			chat.conv.offerChanged = false;
			const meta = this.meta(chat);
			const text = JSON.stringify(meta);
			if (text !== chat.sent) {
				chat.sent = text;
				ops.push({
					o: "meta",
					meta
				});
			}
			if (ops.length === 0) return;
			const event = {
				chat: chat.id,
				ops
			};
			for (const instance of chat.views) lume.views.post(instance, EVENTS.chat, event).catch((error) => {
				if (codeOf$1(error) !== "not_found") lume.log.warn(`a view was not told of a change: ${messageOf$1(error)}`);
			});
		}
		settle(chat) {
			chat.phase = chat.running ? "ready" : "stopped";
			chat.since = void 0;
			this.touch(chat);
		}
		stop(chat, why) {
			const running = chat.running;
			const starting = chat.starting;
			chat.run += 1;
			chat.running = null;
			chat.starting = null;
			for (const answer of chat.answers.values()) answer({ outcome: "cancelled" });
			chat.answers.clear();
			if (chat.phase === "working") chat.conv.endTurn(Date.now(), true);
			chat.since = void 0;
			starting?.();
			if (running) running.stop(why, chat.session);
		}
		broken(chat, code, message, hint, auth) {
			chat.phase = "stopped";
			chat.problem = {
				code,
				message,
				...hint ? { hint } : {},
				...auth ? { auth } : {}
			};
			this.touch(chat);
		}
		/** The same agent again, from nothing or going on with what there was. */
		again(chat, fresh, why) {
			this.stop(chat, why);
			if (fresh) {
				chat.session = void 0;
				chat.fromTerminal = false;
				chat.conv = new Conversation();
				chat.conv.reset();
			}
			chat.phase = "choose";
			chat.problem = void 0;
			this.touch(chat);
			this.start(chat);
		}
		/** Starts the agent's program for a conversation and opens its session. */
		async start(chat) {
			const agent = chat.agent;
			if (!agent) return;
			chat.phase = "starting";
			chat.problem = void 0;
			this.touch(chat);
			const command = agent.acp;
			if (!command) {
				this.broken(chat, ERRORS.notInstalled, `${agent.label} has no program set that this view can talk to.`, "It can still be used in a terminal. Set its protocol command in the settings to use it here.");
				return;
			}
			if (!chat.cwd) {
				this.broken(chat, ERRORS.noFolder, "There is no folder to work in.", "Set the workspace's folder, or open a terminal in the project first.");
				return;
			}
			const cwd = chat.cwd;
			chat.run += 1;
			const run = chat.run;
			const signInWith = chat.signInWith;
			chat.signInWith = void 0;
			let link;
			try {
				link = await openLink(agent, cwd, agent.env ?? {}, {
					update: (session, update) => {
						if (chat.run !== run || chat.session !== void 0 && session !== chat.session) return;
						chat.conv.apply(update, Date.now());
						this.touch(chat);
					},
					permission: (request) => new Promise((resolve) => {
						if (chat.run !== run) {
							resolve({ outcome: "cancelled" });
							return;
						}
						const id = chat.conv.permission(request, Date.now());
						chat.answers.set(id, resolve);
						this.touch(chat);
					}),
					ended: (code, said) => this.ended(chat, run, code, said),
					spawned: (kill) => {
						if (chat.run !== run) kill();
						else chat.starting = kill;
					}
				});
			} catch (error) {
				if (chat.run !== run) return;
				chat.starting = null;
				const kind = error instanceof LinkFailure ? error.kind : "failed";
				if (kind === "denied") this.broken(chat, ERRORS.notAllowed, `Lume has not been allowed to run \`${command.program}\` for this plugin.`, "Allow it in the plugin's settings view, under the agent.");
				else if (kind === "not_found") this.broken(chat, ERRORS.notInstalled, `\`${command.program}\` was not found on this machine.`, agent.install ? `Install it with: ${agent.install}` : `Install ${agent.label}, or change its command in the settings.`);
				else if (kind === "greeting") {
					const said = error instanceof LinkFailure ? error.stderrTail : "";
					this.broken(chat, ERRORS.protocol, `${agent.label} did not start a conversation: ${messageOf$1(error)}`, said !== "" ? said : void 0);
				} else this.broken(chat, ERRORS.protocol, `${agent.label} could not be started: ${messageOf$1(error)}`);
				return;
			}
			if (chat.run !== run) {
				link.stop("it was started again");
				return;
			}
			chat.starting = null;
			chat.running = link;
			const client = link.client;
			try {
				chat.images = client.takesImages;
				const opened = await openSession(client, {
					cwd,
					...chat.session !== void 0 ? { session: chat.session } : {},
					fromTerminal: chat.fromTerminal,
					label: agent.label,
					...signInWith !== void 0 ? { signInWith } : {}
				}, {
					conv: chat.conv,
					session: (id) => {
						chat.session = id;
					},
					now: () => Date.now(),
					live: () => chat.run === run
				});
				if (chat.run !== run) return;
				if (opened.kind === "sign-in") {
					this.wantsSignIn(chat, agent, link, opened.methods, opened.failed);
					return;
				}
				chat.session = opened.session;
				const ways = shownMethods(link.program, command.args, client.authMethods);
				chat.signIn = ways.length > 0 ? {
					program: link.program,
					methods: client.authMethods,
					shown: ways
				} : null;
				chat.fromTerminal = false;
				chat.conv.setup(opened.setup);
				if (link.init.agentInfo?.title && !chat.conv.offer.title) chat.conv.offerChanged = true;
				if (opened.note) chat.conv.note(opened.note, "info", Date.now());
				chat.phase = "ready";
				this.touch(chat);
				await this.applyProfile(chat);
			} catch (error) {
				if (chat.run !== run) return;
				const said = link.stderr();
				this.stop(chat, "it could not be started");
				this.broken(chat, ERRORS.protocol, `${agent.label} did not start a conversation: ${messageOf$1(error)}`, said !== "" ? said : void 0);
			}
		}
		/** The agent will not open a session until the user is signed in: the chat offers how. */
		wantsSignIn(chat, agent, link, methods, failed) {
			const shown = shownMethods(link.program, agent.acp?.args ?? [], methods);
			chat.signIn = shown.length > 0 ? {
				program: link.program,
				methods,
				shown
			} : null;
			this.stop(chat, "the agent wants the user to sign in");
			const lines = [...failed !== void 0 ? [`Signing in did not work: ${failed}`] : [], ...shown.length === 0 ? [`Run \`${agent.tui.program}\` in a terminal once and sign in, then try again.`] : []];
			this.broken(chat, ERRORS.signIn, `${agent.label} wants you to sign in first.`, lines.length > 0 ? lines.join("\n") : void 0, shown.length > 0 ? { methods: shown } : void 0);
		}
		/** The mode and model a profile names, where the agent offers them. */
		async applyProfile(chat) {
			const profile = chat.profile;
			if (!profile) return;
			const [instance] = chat.views;
			if (instance === void 0) return;
			const offer = chat.conv.offer;
			for (const what of ["mode", "model"]) {
				const value = profile[what];
				const list = what === "mode" ? offer.modes : offer.models;
				if (value === void 0 || offer[what] === value || !list.some((one) => one.id === value)) continue;
				try {
					await this.set(instance, what, value);
				} catch (error) {
					lume.log.warn(`the profile's ${what} was not taken: ${messageOf$1(error)}`);
				}
			}
		}
		ended(chat, run, code, said) {
			if (chat.run !== run) return;
			const working = chat.phase === "working";
			this.stop(chat, "the agent's program ended");
			if (working) chat.conv.note("The agent's program ended in the middle of its answer.", "error", Date.now());
			this.broken(chat, ERRORS.protocol, `${chat.agent?.label ?? "The agent"}'s program ended${code === null ? "" : ` with code ${code}`}.`, said !== "" ? said : void 0);
		}
	};
	// src/host.ts
	/**
	* The plugin's code. It keeps the conversations of the chat views, each with an
	* agent's program behind it; switches a pane between an agent's own terminal and its
	* chat; keeps the user's agents, profiles and defaults; and, as before, tells other
	* plugins which terminals run an agent and types text into one when they ask.
	*/
	function fail(code, message, data) {
		throw new lume.LumeError(code, message, data);
	}
	function codeOf(error) {
		return error instanceof lume.LumeError ? String(error.code) : "";
	}
	function messageOf(error) {
		return error instanceof Error ? error.message : String(error);
	}
	function record(value) {
		return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
	}
	var CONFIG_KEY = "config";
	var config = null;
	async function readConfig() {
		if (config === null) config = cleanConfig(await lume.kv.get(CONFIG_KEY).catch(() => null));
		return config;
	}
	async function workspace() {
		const current = await lume.workspace.current();
		return {
			key: workspaceKey(current),
			name: current.name,
			...current.root ? { root: current.root } : {}
		};
	}
	async function prefs() {
		const settings = record(await lume.settings.get().catch(() => null));
		return {
			diffLayout: settings["diff-layout"] === "split" ? "split" : "unified",
			showThinking: settings["show-thinking"] === true
		};
	}
	async function fallbackView() {
		return await lume.settings.get("default-view").catch(() => null) === "terminal" ? "terminal" : "ui";
	}
	/** Whether each program was found, and when that was looked at. */
	var looked = /* @__PURE__ */ new Map();
	var LOOK_AGAIN_MS = 12e4;
	/** Whether a program is on this machine: null when the plugin may not run it. */
	async function onMachine(program) {
		const known = looked.get(program);
		if (known && Date.now() - known.at < LOOK_AGAIN_MS) return known.found;
		let found;
		try {
			await lume.process.run(program, ["--version"], {
				timeoutMs: 4e3,
				stdin: "",
				maxOutput: 4096
			});
			found = true;
		} catch (error) {
			const code = codeOf(error);
			found = code === "not_found" ? false : code === "denied" ? null : true;
		}
		looked.set(program, {
			at: Date.now(),
			found
		});
		return found;
	}
	async function foundOf(agent) {
		const tui = await onMachine(agent.tui.program);
		let acp = false;
		for (const program of agent.acp ? [agent.acp.program, ...agent.acpFallbacks ?? []] : []) {
			acp = program === agent.tui.program ? tui : await onMachine(program);
			if (acp !== false) break;
		}
		return {
			tui: tui === true,
			acp: acp === true,
			...tui === null || acp === null ? { unknown: true } : {}
		};
	}
	async function settingsSnapshot() {
		const current = await readConfig();
		const here = await workspace();
		const agents = agentsOf(current);
		const found = await Promise.all(agents.map(foundOf));
		const rows = agents.map((agent, index) => {
			const original = BUILT_IN.find((one) => one.id === agent.id);
			const changed = original !== void 0 && JSON.stringify(original) !== JSON.stringify(agent);
			const hereOn = current.workspaces[here.key]?.enabled?.[agent.id];
			return {
				agent,
				...changed ? { original } : {},
				enabled: current.agents[agent.id]?.enabled !== false,
				...hereOn !== void 0 ? { enabledHere: hereOn } : {},
				found: found[index]
			};
		});
		const usable = (agent) => {
			const row = rows.find((one) => one.agent.id === agent.id);
			return row !== void 0 && (row.found.acp || row.found.tui);
		};
		const resolved = resolve(current, here.key, await fallbackView(), usable);
		return {
			config: current,
			agents: rows,
			workspace: here,
			resolved: {
				...resolved.agent ? { agent: resolved.agent.id } : {},
				...resolved.profile ? { profile: resolved.profile.id } : {},
				view: resolved.view
			}
		};
	}
	/** A folder some terminal is in, for when the workspace has no folder of its own. */
	async function someFolder() {
		return (await lume.sessions.list().catch(() => [])).find((session) => !session.exited && session.cwd)?.cwd ?? void 0;
	}
	var chats = new Chats({
		config: readConfig,
		workspace,
		found: foundOf,
		prefs,
		folder: someFolder
	});
	lume.onDeactivate(() => chats.shutdown());
	/** The program in the front of each session, as the sessions last reported it. */
	var front = /* @__PURE__ */ new Map();
	/** The terminals opened to sign in to an agent, by session: the conversation that waits, and the pane. */
	var signIns = /* @__PURE__ */ new Map();
	/** The code a session's program ended with, where it ended with one. */
	function exitCode(details) {
		const code = record(details)["code"];
		return typeof code === "number" ? code : null;
	}
	async function programNames() {
		const set = await lume.settings.get("programs").catch(() => null);
		const listed = (typeof set === "string" ? set : "").split(",").map((name) => plain(name.trim())).filter((name) => name !== "");
		const own = agentsOf(await readConfig()).map((agent) => plain(agent.tui.program));
		return [.../* @__PURE__ */ new Set([...listed, ...own])];
	}
	async function terminalAgents() {
		const names = await programNames();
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
	var PANES_KEY = "panes";
	async function paneRecords() {
		return record(await lume.kv.get(PANES_KEY).catch(() => null));
	}
	async function setPaneRecord(pane, value) {
		const records = { ...await paneRecords() };
		const sessions = await lume.sessions.list().catch(() => null);
		if (sessions !== null) {
			const open = new Set(sessions.map((one) => one.pane));
			for (const key of Object.keys(records)) if (!open.has(key) && key !== pane) delete records[key];
		}
		if (value === null) delete records[pane];
		else records[pane] = value;
		await lume.kv.set(PANES_KEY, records);
	}
	/** The panes whose header offers the chat now. */
	var offered = /* @__PURE__ */ new Set();
	var offering = null;
	/** Shows the chat button in the header of each terminal that runs an agent. */
	async function offerChat() {
		const defs = agentsOf(await readConfig());
		const running = await terminalAgents().catch(() => []);
		const next = /* @__PURE__ */ new Set();
		for (const agent of running) if (defs.find((one) => plain(one.tui.program) === agent.program)?.acp) next.add(agent.pane);
		for (const pane of next) if (!offered.has(pane)) await lume.status.set("view", { selected: "terminal" }, pane).catch(() => {});
		for (const pane of offered) if (!next.has(pane) && ![...chatPanes.values()].includes(pane)) await lume.status.clear("view", pane).catch(() => {});
		offered = next;
	}
	function offerSoon() {
		if (offering !== null) return;
		offering = lume.timers.setTimeout(() => {
			offering = null;
			offerChat();
		}, 300);
	}
	lume.sessions.onEvent((report) => {
		if (report.kind === "foreground") {
			const details = report.details;
			if (typeof details?.name === "string" && details.name !== "") front.set(report.session, details.name);
			else front.delete(report.session);
			offerSoon();
		} else if (report.kind === "exit") {
			front.delete(report.session);
			offerSoon();
			const signedIn = signIns.get(report.session);
			if (signedIn !== void 0) {
				signIns.delete(report.session);
				const code = exitCode(report.details);
				chats.signedIn(signedIn.chat, code);
				if (code === 0) lume.layout.apply({
					type: "close",
					pane: signedIn.pane
				}).catch(() => {});
			}
		} else if (report.kind === "state") offerSoon();
	});
	offerSoon();
	lume.services.export("list", () => terminalAgents());
	/** The most text a send may hold. */
	var TEXT_MAX = 65536;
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
		const agent = (await terminalAgents()).find((one) => one.pane === pane);
		if (!agent) throw new lume.LumeError(ERRORS.notRunning, "No coding agent is running in that pane.", { pane });
		const ticket = `s${Date.now().toString(36)}${nextTicket++}`;
		const outcome = { state: "waiting" };
		sends.set(ticket, outcome);
		const typed = `\x1b[200~${text.replace(/\x1b/g, "")}\x1b[201~\r`;
		lume.panes.write(pane, typed).then(() => {
			outcome.state = "sent";
		}, (error) => {
			const denied = error instanceof lume.LumeError && error.code === "denied";
			outcome.state = denied ? "declined" : "failed";
			outcome.message = messageOf(error);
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
	async function folderForNew() {
		const folder = (await workspace()).root ?? await someFolder();
		if (!folder) fail(ERRORS.noFolder, "There is no folder to work in: set the workspace's folder, or open a terminal in the project first.");
		return folder;
	}
	/** Opens a terminal that runs an agent's own program, beside a pane or in a tab. */
	async function openTerminal(agent, cwd, session, beside) {
		try {
			return (await lume.sessions.spawn(void 0, {
				program: agent.tui.program,
				args: tuiArgs(agent, session),
				cwd,
				...agent.env && Object.keys(agent.env).length > 0 ? { env: { ...agent.env } } : {},
				place: beside === void 0 ? "tab" : "right",
				...beside === void 0 ? {} : { pane: beside }
			})).pane;
		} catch (error) {
			const code = codeOf(error);
			if (code === "not_found") fail(ERRORS.notInstalled, `\`${agent.tui.program}\` was not found on this machine.`);
			if (code === "denied") fail(ERRORS.notAllowed, `Lume has not been allowed to run \`${agent.tui.program}\` for this plugin. Allow it in the plugin's settings view.`);
			throw error;
		}
	}
	async function openChat(state, title) {
		await lume.ui.openView(VIEWS.chat, {
			state,
			place: "tab",
			title
		});
	}
	async function newSession(agentId, profileId, view) {
		const current = await readConfig();
		const here = await workspace();
		const defs = agentsOf(current).filter((agent) => enabled(current, here.key, agent.id));
		const picked = resolve(current, here.key, await fallbackView());
		const profile = profileId !== void 0 ? current.profiles.find((one) => one.id === profileId) ?? null : agentId === void 0 ? picked.profile : null;
		const wanted = profile?.agent ?? agentId ?? picked.agent?.id;
		let agent = defs.find((one) => one.id === wanted) ?? null;
		if (agent === null && agentId === void 0 && profileId === void 0) for (const def of defs) {
			const found = await foundOf(def);
			if (found.acp || found.tui) {
				agent = def;
				break;
			}
		}
		const shown = view ?? profile?.view ?? picked.view;
		if (agent === null) {
			await openChat({}, "Agent");
			return;
		}
		if (shown === "terminal") {
			const cwd = await folderForNew();
			await openTerminal(agent, cwd, void 0);
			return;
		}
		await openChat({
			agent: agent.id,
			...profile ? { profile: profile.id } : {}
		}, agent.label);
	}
	/** The pane a chat view was put in for a terminal, in the terminal's place. */
	async function swapIn(old, made) {
		await lume.layout.apply({
			type: "swap",
			a: old,
			b: made
		});
		await lume.layout.apply({
			type: "close",
			pane: old
		});
		await lume.layout.apply({
			type: "focus",
			target: {
				type: "pane",
				pane: made
			}
		}).catch(() => {});
	}
	/** A terminal that runs an agent becomes that agent's chat, where the terminal was. */
	async function toUi(pane) {
		const current = await readConfig();
		const known = (await paneRecords())[pane];
		const running = (await terminalAgents()).find((one) => one.pane === pane);
		const defs = agentsOf(current);
		const agent = defs.find((one) => one.id === known?.agent) ?? defs.find((one) => running && plain(one.tui.program) === running.program);
		if (!agent) fail(ERRORS.notRunning, "No coding agent that the plugin knows is running in that pane.");
		if (!agent.acp) fail(ERRORS.notInstalled, `${agent.label} has no program set that the chat can talk to. Set one in the plugin's settings view.`);
		const cwd = running?.cwd ?? known?.cwd ?? await folderForNew();
		if (!await lume.ui.confirm(`Show ${agent.label} as a chat?`, known?.session || canResume(agent) ? "The agent's program in this terminal is ended, and the chat goes on with its conversation where the agent can hand it over." : "The agent's program in this terminal is ended. This agent cannot hand its conversation over, so the chat starts a new one.", { confirm: "Show as chat" })) return;
		const state = {
			...known ? { chat: known.chat } : {},
			agent: agent.id,
			cwd,
			...known?.session ? { session: known.session } : {},
			fromTerminal: true
		};
		const made = record(record(await lume.layout.apply({
			type: "split",
			pane,
			dir: "right",
			ratio: 5e5,
			content: {
				type: "plugin_view",
				plugin: lume.self.id,
				view: VIEWS.chat,
				state
			}
		}))["created"])["pane"];
		if (typeof made !== "string") fail("failed", "The chat's pane was not made.");
		await swapIn(pane, made);
		await lume.layout.apply({
			type: "pane_rename",
			pane: made,
			title: agent.label
		}).catch(() => {});
		await setPaneRecord(pane, null);
		offerSoon();
	}
	/** A chat becomes the agent's own terminal, where the chat was. */
	async function toTerminal(instance, pane) {
		if (pane === void 0) fail("invalid", "Only a chat in a pane can become a terminal.");
		const released = await chats.release(instance);
		let made;
		try {
			made = await openTerminal(released.agent, released.cwd, released.session, pane);
		} catch (error) {
			await chats.restart(instance, false).catch(() => {});
			throw error;
		}
		await setPaneRecord(made, {
			chat: released.chat,
			agent: released.agent.id,
			cwd: released.cwd,
			...released.session ? { session: released.session } : {}
		});
		await swapIn(pane, made);
		offerSoon();
	}
	function paneArg(args) {
		const pane = record(args)["pane"];
		return typeof pane === "string" ? pane : void 0;
	}
	/** The terminal that runs an agent, where there is just one: the one that is meant. */
	async function onlyAgentTerminal() {
		const running = await terminalAgents();
		return running.length === 1 ? running[0]?.pane : void 0;
	}
	lume.commands.register("new-chat", async () => {
		await newSession();
		return null;
	});
	lume.commands.register("new-chat-with", async () => {
		const current = await readConfig();
		const here = await workspace();
		const defs = agentsOf(current).filter((agent) => enabled(current, here.key, agent.id));
		const items = [...current.profiles.filter((profile) => defs.some((agent) => agent.id === profile.agent)).map((profile) => ({
			id: `profile:${profile.id}`,
			label: profile.name,
			detail: `Profile · ${defs.find((agent) => agent.id === profile.agent)?.label ?? profile.agent}${profile.notes ? ` · ${profile.notes}` : ""}`.slice(0, 200)
		})), ...defs.flatMap((agent) => [{
			id: `ui:${agent.id}`,
			label: agent.label,
			detail: "As a chat"
		}, {
			id: `terminal:${agent.id}`,
			label: `${agent.label} in a terminal`,
			detail: `Runs ${agent.tui.program}`
		}])];
		const chosen = await lume.ui.pick(items, {
			title: "New agent session",
			placeholder: "An agent or a profile"
		});
		if (chosen === null) return null;
		const [kind, id] = [chosen.slice(0, chosen.indexOf(":")), chosen.slice(chosen.indexOf(":") + 1)];
		if (kind === "profile") await newSession(void 0, id);
		else await newSession(id, void 0, kind === "terminal" ? "terminal" : "ui");
		return null;
	});
	lume.commands.register("to-ui", async (args) => {
		const pane = paneArg(args) ?? await onlyAgentTerminal();
		if (pane === void 0) fail(ERRORS.notRunning, "Use the Chat button in the header of the agent's terminal: the plugin cannot tell which terminal is meant.");
		await toUi(pane);
		return null;
	});
	lume.commands.register("to-terminal", async (args) => {
		const pane = paneArg(args);
		const views = await lume.views.instances(VIEWS.chat);
		const view = pane !== void 0 ? views.find((one) => one.pane === pane) : views.length === 1 ? views[0] : void 0;
		if (!view) fail(ERRORS.noSession, "There is no agent's chat in that pane. Use Terminal in the header of the chat's pane.");
		await toTerminal(view.instance, view.pane ?? void 0);
		return null;
	});
	lume.commands.register("show-as", async (args) => {
		const pane = paneArg(args);
		const wanted = record(args)["value"];
		if (pane === void 0 || wanted !== "ui" && wanted !== "terminal") fail("invalid", "The switch names a pane and one of its two forms.");
		const view = (await lume.views.instances(VIEWS.chat)).find((one) => one.pane === pane);
		if (wanted === "terminal") {
			if (view) await toTerminal(view.instance, pane);
		} else if (!view) await toUi(pane);
		return null;
	});
	lume.commands.register("toggle", async (args) => {
		const pane = paneArg(args);
		const views = await lume.views.instances(VIEWS.chat);
		const view = pane !== void 0 ? views.find((one) => one.pane === pane) : void 0;
		if (view) {
			await toTerminal(view.instance, view.pane ?? void 0);
			return null;
		}
		const terminal = pane ?? (views.length === 0 ? await onlyAgentTerminal() : void 0);
		const running = terminal === void 0 ? void 0 : (await terminalAgents()).find((one) => one.pane === terminal);
		if (terminal !== void 0 && running) {
			await toUi(terminal);
			return null;
		}
		if (views.length === 1 && views[0]) {
			await toTerminal(views[0].instance, views[0].pane ?? void 0);
			return null;
		}
		fail(ERRORS.notRunning, "Use the switch in the header of the agent's pane: the plugin cannot tell which agent is meant.");
	});
	lume.commands.register("settings", async () => {
		await lume.ui.openView(VIEWS.settings, {
			place: "tab",
			reuse: true,
			title: "Agents"
		});
		return null;
	});
	/** The chat panes whose header holds the switch to the terminal and the settings. */
	var chatPanes = /* @__PURE__ */ new Map();
	/** Puts a chat's controls in the header of its pane, beside the pane's own buttons. */
	function headerFor(instance, pane) {
		if (pane === void 0) return;
		chatPanes.set(instance, pane);
		lume.status.set("view", { selected: "ui" }, pane).catch(() => {});
		lume.status.set("agent-settings", { tooltip: "Agents, profiles and defaults" }, pane).catch(() => {});
	}
	lume.views.onClose((view) => {
		if (view.view !== VIEWS.chat) return;
		chats.closed(view.instance);
		const pane = chatPanes.get(view.instance) ?? view.pane;
		chatPanes.delete(view.instance);
		if (pane !== void 0) {
			if (!offered.has(pane)) lume.status.clear("view", pane).catch(() => {});
			lume.status.clear("agent-settings", pane).catch(() => {});
		}
	});
	lume.views.handle(CALLS.open, (args, from) => {
		headerFor(from.instance, from.pane);
		return chats.open(record(args), from.instance);
	});
	/** The chat in a pane, for a command run from that pane's header or menu. */
	async function chatIn(args) {
		const pane = paneArg(args);
		const views = await lume.views.instances(VIEWS.chat);
		const view = pane !== void 0 ? views.find((one) => one.pane === pane) : views.length === 1 ? views[0] : void 0;
		if (!view) fail(ERRORS.noSession, "There is no agent's chat in that pane.");
		return view.instance;
	}
	lume.commands.register("new-conversation", async (args) => {
		await chats.restart(await chatIn(args), true);
		return null;
	});
	lume.commands.register("restart-agent", async (args) => {
		await chats.restart(await chatIn(args), false);
		return null;
	});
	lume.views.handle(CALLS.send, async (args, from) => {
		await chats.send(from.instance, record(args));
		return null;
	});
	lume.views.handle(CALLS.cancel, (_args, from) => {
		chats.cancel(from.instance);
		return null;
	});
	lume.views.handle(CALLS.permit, (args, from) => {
		const { block, option } = record(args);
		if (typeof block !== "string" || typeof option !== "string") fail("invalid", "An answer names its question and an option.");
		chats.permit(from.instance, block, option);
		return null;
	});
	for (const [call, what] of [
		[CALLS.setMode, "mode"],
		[CALLS.setModel, "model"],
		[CALLS.setEffort, "effort"]
	]) lume.views.handle(call, async (args, from) => {
		const value = record(args)["value"];
		if (typeof value !== "string") fail("invalid", "A choice has a value.");
		await chats.set(from.instance, what, value);
		return null;
	});
	lume.views.handle(CALLS.setOption, async (args, from) => {
		const { id, value } = record(args);
		if (typeof id !== "string" || typeof value !== "string" && typeof value !== "boolean") fail("invalid", "An option is named, and set to a value or to on or off.");
		await chats.setOption(from.instance, id, value);
		return null;
	});
	lume.views.handle(CALLS.signIn, async (args, from) => {
		const method = record(args)["method"];
		if (typeof method !== "string") fail("invalid", "A way of signing in is named.");
		const terminal = await chats.signIn(from.instance, method);
		if (terminal === null) return null;
		let opened;
		try {
			opened = await lume.sessions.spawn(void 0, {
				program: terminal.program,
				args: terminal.args,
				cwd: terminal.cwd,
				...Object.keys(terminal.env).length > 0 ? { env: terminal.env } : {},
				place: from.pane === void 0 ? "tab" : "down",
				...from.pane === void 0 ? {} : { pane: from.pane }
			});
		} catch (error) {
			const code = codeOf(error);
			if (code === "not_found") fail(ERRORS.notInstalled, `\`${terminal.program}\` was not found on this machine.`);
			if (code === "denied") fail(ERRORS.notAllowed, `Lume has not been allowed to run \`${terminal.program}\` for this plugin. Allow it in the plugin's settings view.`);
			throw error;
		}
		lume.layout.apply({
			type: "pane_rename",
			pane: opened.pane,
			title: terminal.title
		}).catch(() => {});
		if (opened.session !== void 0) signIns.set(opened.session, {
			chat: terminal.chat,
			pane: opened.pane
		});
		return null;
	});
	lume.views.handle(CALLS.choose, async (args, from) => {
		const { agent, profile } = record(args);
		await chats.choose(from.instance, typeof agent === "string" ? agent : void 0, typeof profile === "string" ? profile : void 0);
		return null;
	});
	lume.views.handle(CALLS.restart, async (args, from) => {
		await chats.restart(from.instance, record(args)["fresh"] === true);
		return null;
	});
	lume.views.handle(CALLS.toTerminal, async (_args, from) => {
		await toTerminal(from.instance, from.pane);
		return null;
	});
	lume.views.handle(CALLS.copy, async (args) => {
		const text = record(args)["text"];
		if (typeof text !== "string") fail("invalid", "There is nothing to copy.");
		await lume.clipboard.write(text);
		return null;
	});
	lume.views.handle(CALLS.openPath, async (args, from) => {
		const path = record(args)["path"];
		if (typeof path !== "string" || path === "") fail("invalid", "There is no path to open.");
		const absolute = /^([A-Za-z]:[\\/]|\/)/.test(path);
		const base = absolute ? "" : chats.of(from.instance).cwd ?? "";
		const full = absolute ? path : `${base.replace(/[\\/]+$/, "")}/${path}`;
		await lume.commands.execute("lume.app.open", { path: full });
		return null;
	});
	lume.views.handle(CALLS.openSettings, async () => {
		await lume.ui.openView(VIEWS.settings, {
			place: "tab",
			reuse: true,
			title: "Agents"
		});
		return null;
	});
	/** The workspace's files by name, read once in a while, for mentioning one. */
	var files = null;
	var FILES_MAX = 6e3;
	var FILES_AGE_MS = 3e4;
	var SKIPPED = /* @__PURE__ */ new Set([
		".git",
		"node_modules",
		"target",
		"dist",
		"build",
		".venv",
		"__pycache__",
		".next",
		"vendor"
	]);
	async function workspaceFiles(root) {
		if (files && files.root === root && Date.now() - files.at < FILES_AGE_MS) return files.list;
		const list = [];
		const queue = [""];
		while (queue.length > 0 && list.length < FILES_MAX) {
			const folder = queue.shift();
			let entries;
			try {
				entries = await lume.fs.list(folder === "" ? "${workspace}" : `\${workspace}/${folder}`);
			} catch {
				continue;
			}
			for (const entry of entries) {
				if (SKIPPED.has(entry.name) || entry.name.startsWith(".")) continue;
				const path = folder === "" ? entry.name : `${folder}/${entry.name}`;
				if (entry.kind === "dir") {
					list.push({
						path: `${path}/`,
						dir: true
					});
					queue.push(path);
				} else if (entry.kind === "file") list.push({
					path,
					dir: false
				});
				if (list.length >= FILES_MAX) break;
			}
		}
		files = {
			at: Date.now(),
			root,
			list
		};
		return list;
	}
	lume.views.handle(CALLS.files, async (args) => {
		const query = String(record(args)["query"] ?? "").toLowerCase();
		const here = await workspace();
		if (!here.root) return [];
		const all = await workspaceFiles(here.root);
		const hits = [];
		for (const pass of [0, 1]) for (const file of all) {
			if (hits.length >= 30) break;
			const at = (file.path.replace(/\/$/, "").split("/").pop() ?? "").toLowerCase().indexOf(query);
			const inPath = file.path.toLowerCase().includes(query);
			if (pass === 0 ? at === 0 : at !== 0 && inPath) hits.push(file);
		}
		return hits;
	});
	lume.views.handle(CALLS.settingsGet, async (args) => {
		if (record(args)["look"] === true) looked.clear();
		return settingsSnapshot();
	});
	async function settingsChanged() {
		const snapshot = await settingsSnapshot();
		await lume.views.post(VIEWS.settings, EVENTS.settings, snapshot).catch(() => {});
		await chats.choicesChanged();
		offerSoon();
	}
	lume.views.handle(CALLS.settingsSet, async (args) => {
		const next = cleanConfig(record(args)["config"]);
		config = next;
		await lume.kv.set(CONFIG_KEY, next);
		await settingsChanged();
		return null;
	});
	/** Asks the user to let the plugin run a program an agent of theirs needs. */
	lume.views.handle(CALLS.allow, async (args) => {
		const program = record(args)["program"];
		if (typeof program !== "string" || !validProgram(program)) fail("invalid", "A program is named by its name alone, as `claude`: letters, digits and . _ + -.");
		if (GRANTED.some((name) => plain(name) === plain(program))) return true;
		const granted = await lume.permissions.request("process.run", [program], `to run ${program} as a coding agent you added`);
		looked.delete(program);
		if (granted) await settingsChanged();
		return granted;
	});
	lume.settings.onChange(() => {
		chats.choicesChanged();
		offerSoon();
	});
	lume.workspace.onChange(() => {
		files = null;
		settingsChanged();
	});
})();

//# sourceMappingURL=host.js.map