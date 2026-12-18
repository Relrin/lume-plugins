(function() {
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
		/** One page of the sessions the chat's agent knows of, with where each is open now. */
		sessions: "chat.sessions",
		/** Opens one of those sessions in the chat: in its place, shared with the chat that has it, or followed. */
		openPast: "chat.open-past",
		/** Brings forward the pane that has a session: the terminal a chat follows, or another. */
		goTo: "chat.go-to",
		/** Ends the terminal a chat follows, and goes on with its session in the chat. */
		takeOver: "chat.take-over",
		/** Goes on with a followed session in the chat, once nothing else has it. */
		continueHere: "chat.continue",
		/** The warning about a mode that asks nothing was put away: it is not shown again. */
		autoWarned: "chat.auto-warned",
		files: "files.search",
		copy: "copy",
		openPath: "open",
		openSettings: "settings.open",
		settingsGet: "settings.get",
		settingsSet: "settings.set",
		/** Asks to be allowed to run the program of an agent the user added. */
		allow: "settings.allow",
		/** Asks to be allowed to run the agents' programs in a distribution of WSL. */
		allowOn: "settings.allow-on"
	};
	/** The events the plugin's code sends its views. */
	var EVENTS = {
		/** Changes to one conversation, in order. */
		chat: "chat",
		/** The settings changed, or which agents were found. */
		settings: "settings",
		/** The button in the pane's header was pressed: the chat shows its agent's sessions. */
		sessions: "sessions"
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
		/** The agent waits for the user's answer, so nothing is sent to it for them. */
		blocked: "agents.blocked",
		noSession: "agents.no-session",
		/** No coding agent runs in that pane. */
		notRunning: "agents.not-running",
		noFolder: "agents.no-folder",
		/** The agent wants the user to sign in to it first. */
		signIn: "agents.sign-in",
		/** No profile was chosen for that kind of work, so it is not done. */
		jobOff: "agents.job-off",
		/** The profile that was named is not there, or its agent cannot be used. */
		noProfile: "agents.no-profile",
		unknown: "agents.unknown",
		/**
		* What was asked for is on a machine agents cannot run on: over SSH or on a Rex
		* server, where agents run on this machine and in WSL only; `data` is `{ machine, label }`.
		*/
		elsewhere: "agents.elsewhere",
		/**
		* The session is open in another pane, whose agent's program has it: `data` is
		* `{ pane, kind }`, `kind` being `terminal` or `chat`.
		*/
		inUse: "agents.in-use"
	};
	var EFFORTS = [
		"low",
		"medium",
		"high",
		"max"
	];
	var EFFORT_LABELS = {
		low: "Low",
		medium: "Medium",
		high: "High",
		max: "Max"
	};
	var AGENT_MODES = [
		"ask",
		"auto",
		"read"
	];
	var MODE_LABELS = {
		ask: "Ask before edits",
		auto: "Auto-accept edits",
		read: "Read-only"
	};
	var JOBS = [
		"sessions",
		"review",
		"commit",
		"pr"
	];
	var JOB_LABELS = {
		sessions: "New sessions",
		review: "Git review",
		commit: "Commit messages",
		pr: "PR descriptions"
	};
	/** The most a profile's instructions may hold. */
	var NOTES_MAX = 4e3;
	// src/host/catalogue.ts
	/** Where models are run, by the names profiles use. */
	var PROVIDERS = {
		anthropic: {
			name: "Anthropic",
			icon: "provider-anthropic"
		},
		bedrock: {
			name: "Amazon Bedrock",
			icon: "provider-bedrock"
		},
		vertex: {
			name: "Vertex AI",
			icon: "provider-vertex"
		},
		openai: {
			name: "OpenAI",
			icon: "provider-openai"
		},
		azure: {
			name: "Azure OpenAI",
			icon: "provider-azure"
		},
		google: {
			name: "Google AI",
			icon: "provider-google"
		},
		github: {
			name: "GitHub",
			icon: "provider-github"
		},
		openrouter: {
			name: "OpenRouter",
			icon: "provider-openrouter"
		},
		ollama: {
			name: "Ollama (local)",
			icon: "provider-ollama"
		},
		cursor: {
			name: "Cursor",
			icon: "cursor"
		},
		qwen: {
			name: "Qwen",
			icon: "qwen"
		}
	};
	var NO_MODES = {
		ask: [],
		auto: [],
		read: []
	};
	var NO_EFFORTS = {
		low: [],
		medium: [],
		high: [],
		max: []
	};
	/** An agent whose efforts are called what a profile calls them. */
	var PLAIN_EFFORTS = {
		low: ["low"],
		medium: ["medium"],
		high: ["high"],
		max: ["max", "xhigh"]
	};
	var CATALOGUE = [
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
			adapter: {
				package: "@agentclientprotocol/claude-agent-acp",
				bin: "claude-agent-acp"
			},
			install: "npm install -g @agentclientprotocol/claude-agent-acp",
			installTui: "npm install -g @anthropic-ai/claude-code",
			tile: "claude",
			providers: [
				"anthropic",
				"bedrock",
				"vertex"
			],
			apply: {
				anthropic: {},
				bedrock: { env: { CLAUDE_CODE_USE_BEDROCK: "1" } },
				vertex: { env: { CLAUDE_CODE_USE_VERTEX: "1" } }
			},
			modes: {
				ask: ["default"],
				auto: ["acceptEdits"],
				read: ["plan"]
			},
			efforts: PLAIN_EFFORTS,
			flags: {
				model: ["--model", "{value}"],
				mode: {
					ask: ["--permission-mode", "manual"],
					auto: ["--permission-mode", "acceptEdits"],
					read: ["--permission-mode", "plan"]
				},
				effort: {
					low: ["--effort", "low"],
					medium: ["--effort", "medium"],
					high: ["--effort", "high"],
					max: ["--effort", "max"]
				}
			},
			models: { anthropic: [
				{
					id: "opus",
					name: "Opus"
				},
				{
					id: "sonnet",
					name: "Sonnet"
				},
				{
					id: "haiku",
					name: "Haiku"
				}
			] }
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
			adapter: {
				package: "@agentclientprotocol/codex-acp",
				bin: "codex-acp"
			},
			install: "npm install -g @agentclientprotocol/codex-acp",
			installTui: "npm install -g @openai/codex",
			image: "codex",
			providers: ["openai", "azure"],
			apply: { openai: {} },
			modes: {
				ask: [],
				auto: [],
				read: ["read-only"]
			},
			efforts: PLAIN_EFFORTS,
			flags: {
				model: ["--model", "{value}"],
				mode: {
					ask: [],
					read: ["--sandbox", "read-only"]
				},
				effort: {
					low: ["-c", "model_reasoning_effort=low"],
					medium: ["-c", "model_reasoning_effort=medium"],
					high: ["-c", "model_reasoning_effort=high"],
					max: ["-c", "model_reasoning_effort=max"]
				}
			},
			models: {}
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
			newId: ["--session-id", "{session}"],
			adapter: {
				package: "pi-acp",
				bin: "pi-acp"
			},
			install: "npm install -g pi-acp",
			installTui: "npm install -g @earendil-works/pi-coding-agent",
			image: "pi",
			providers: [
				"anthropic",
				"openai",
				"openrouter",
				"ollama"
			],
			apply: {
				anthropic: {},
				openai: {},
				openrouter: {},
				ollama: {}
			},
			providerInModel: true,
			modes: NO_MODES,
			efforts: {
				low: ["low"],
				medium: ["medium"],
				high: ["high"],
				max: [
					"max",
					"xhigh",
					"high"
				]
			},
			flags: {
				model: ["--model", "{value}"],
				effort: {
					low: ["--thinking", "low"],
					medium: ["--thinking", "medium"],
					high: ["--thinking", "high"],
					max: ["--thinking", "max"]
				}
			},
			models: {}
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
			resume: ["--resume", "{session}"],
			installTui: "npm install -g @google/gemini-cli",
			tile: "gemini",
			providers: ["google", "vertex"],
			apply: {
				google: {},
				vertex: { env: { GOOGLE_GENAI_USE_VERTEXAI: "true" } }
			},
			modes: {
				ask: ["default"],
				auto: ["autoEdit"],
				read: ["plan"]
			},
			efforts: NO_EFFORTS,
			flags: {
				model: ["--model", "{value}"],
				mode: {
					ask: ["--approval-mode", "default"],
					auto: ["--approval-mode", "auto_edit"],
					read: ["--approval-mode", "plan"]
				}
			},
			models: {}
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
			resume: ["--session", "{session}"],
			installTui: "npm install -g opencode-ai",
			tile: "opencode",
			providers: [
				"anthropic",
				"openai",
				"openrouter"
			],
			apply: {
				anthropic: {},
				openai: {},
				openrouter: {}
			},
			providerInModel: true,
			modes: NO_MODES,
			efforts: PLAIN_EFFORTS,
			flags: {},
			models: {}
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
			resume: [],
			installTui: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
			image: "antigravity",
			providers: ["google"],
			apply: { google: {} },
			modes: NO_MODES,
			efforts: NO_EFFORTS,
			flags: {
				model: ["--model", "{value}"],
				mode: {
					ask: [],
					auto: ["--mode=accept-edits"],
					read: ["--mode=plan"]
				}
			},
			models: {}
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
			resume: ["--resume", "{session}"],
			installTui: "npm install -g @github/copilot",
			tile: "copilot",
			providers: ["github"],
			apply: { github: {} },
			modes: NO_MODES,
			efforts: NO_EFFORTS,
			flags: {
				model: ["--model={value}"],
				mode: {
					ask: ["--mode=interactive"],
					read: ["--mode=plan"]
				},
				effort: {
					low: ["--effort=low"],
					medium: ["--effort=medium"],
					high: ["--effort=high"],
					max: ["--effort=max"]
				}
			},
			models: {}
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
			resume: ["--resume", "{session}"],
			installTui: "curl https://cursor.com/install -fsS | bash",
			tile: "cursor",
			providers: ["cursor"],
			apply: { cursor: {} },
			modes: {
				ask: ["agent"],
				auto: [],
				read: ["plan"]
			},
			efforts: NO_EFFORTS,
			flags: {
				model: ["--model", "{value}"],
				mode: {
					ask: [],
					read: ["--mode", "plan"]
				}
			},
			models: {}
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
			resume: [],
			installTui: "brew install block-goose-cli",
			image: "goose",
			providers: [
				"anthropic",
				"openai",
				"ollama"
			],
			apply: {},
			modes: NO_MODES,
			efforts: NO_EFFORTS,
			flags: {},
			models: {}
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
			resume: [],
			installTui: "npm install -g @qwen-code/qwen-code",
			tile: "qwen",
			providers: ["qwen"],
			apply: { qwen: {} },
			modes: NO_MODES,
			efforts: PLAIN_EFFORTS,
			flags: {
				model: ["--model", "{value}"],
				mode: {
					ask: ["--approval-mode", "default"],
					auto: ["--approval-mode", "auto-edit"],
					read: ["--approval-mode", "plan"]
				}
			},
			models: {}
		}
	];
	/** The agents built in, as the rest of the plugin has them: what the user may change. */
	var BUILT_IN = CATALOGUE.map((agent) => ({
		id: agent.id,
		label: agent.label,
		tui: agent.tui,
		acp: agent.acp,
		...agent.acpFallbacks ? { acpFallbacks: agent.acpFallbacks } : {},
		resume: agent.resume,
		...agent.install ? { install: agent.install } : {}
	}));
	/** What is known of an agent beyond its programs; nothing of one the user added. */
	function catalogueOf(id) {
		return id === void 0 ? void 0 : CATALOGUE.find((agent) => agent.id === id);
	}
	/** The picture a pane that runs an agent is known by: a tile, or one of the plugin's. */
	function pictureOf(id) {
		const known = catalogueOf(id);
		return known?.tile ?? known?.image ?? "agents";
	}
	/**
	* The agent's ids for a mode a profile names, in the order they are tried. An agent the
	* user added has none: what it calls its modes is not known.
	*/
	function modeIds(id, mode) {
		return catalogueOf(id)?.modes[mode] ?? [];
	}
	/** The agent's values for an effort; an agent the user added is tried with the plain word. */
	function effortIds(id, effort) {
		const known = catalogueOf(id);
		return known ? known.efforts[effort] : PLAIN_EFFORTS[effort];
	}
	/**
	* What a mode of an agent lets it do unasked, for drawing it: by what is known of the
	* agent, or else by what the mode is called. A mode that lets everything through is
	* told from one that only lets edits through, since it is the one to be warned of.
	*/
	function modeKind(id, mode, name = "") {
		const words = `${mode} ${name}`.toLowerCase();
		if (/bypass|yolo|danger|full[\s_-]?auto|don.?t[\s_-]?ask|skip[\s_-]?perm|\bauto\b(?!.*edit)/.test(words)) return "auto";
		const known = catalogueOf(id);
		if (known?.modes.read.includes(mode)) return "plan";
		if (known?.modes.auto.includes(mode)) return "edits";
		if (known?.modes.ask.includes(mode)) return "ask";
		if (/plan|read|architect/.test(words)) return "plan";
		if (/accept|edit|write/.test(words)) return "edits";
		if (/default|ask|manual|normal|agent|code|build/.test(words)) return "ask";
		return "other";
	}
	/**
	* The mode a profile meant by a word of the agent's own, as profiles were once kept:
	* `plan` for Claude Code is read-only. Nothing where the word is not known.
	*/
	function modeFromWord(id, word) {
		if (word === "ask" || word === "auto" || word === "read") return word;
		const known = catalogueOf(id);
		if (!known) return void 0;
		for (const mode of [
			"ask",
			"auto",
			"read"
		]) if (known.modes[mode].includes(word)) return mode;
	}
	// src/host/agents.ts
	/**
	* The coding agents the plugin knows of, and what the user made of them: which are
	* turned on, which were added, the profiles and the defaults, for the user and for one
	* workspace over that. Nothing here calls anything.
	*/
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
	/** The profile each kind of work uses in a workspace: its own choices, over the user's. */
	function usesFor(config, workspace) {
		const uses = {
			...config.uses,
			...config.workspaces[workspace]?.uses ?? {}
		};
		for (const job of JOBS) if (uses[job] === "") delete uses[job];
		return uses;
	}
	/** The profile that goes by a name, or null where there is none. */
	function profileOf(config, id) {
		return id === void 0 ? null : config.profiles.find((one) => one.id === id) ?? null;
	}
	/**
	* What a kind of work uses in a workspace. The profile chosen for it decides, if it is
	* there and its agent is turned on and, where that is known, found on the machine.
	* Without one, a new session is with the default agent, or else the first agent that
	* can be used; any other kind of work is not done.
	*/
	function resolve(config, workspace, fallbackView, job = "sessions", found) {
		const defaults = defaultsFor(config, workspace);
		const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
		const byId = (id) => agents.find((agent) => agent.id === id) ?? null;
		const view = defaults.view ?? fallbackView;
		const profile = config.profiles.find((one) => one.id === usesFor(config, workspace)[job]) ?? null;
		const fromProfile = profile ? byId(profile.agent) : null;
		if (profile && fromProfile && (!found || found(fromProfile))) return {
			agent: fromProfile,
			profile,
			view: profile.view ?? view
		};
		if (job !== "sessions") return {
			agent: null,
			profile: null,
			view
		};
		const chosen = byId(defaults.agent);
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
	/**
	* Whether an agent can be used, from which of its programs were found: as a terminal
	* and a chat, as a terminal only, or not at all; not known where the plugin may not
	* run one of them to see.
	*/
	function agentState(found) {
		if (found.tui && found.acp) return "ready";
		if (found.unknown) return "unknown";
		return found.tui ? "limited" : "missing";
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
			...view ? { view } : {}
		};
	}
	var ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
	/**
	* The profiles kinds of work use, from whatever was stored. `orNone` keeps a kind that
	* names no profile, which is how a workspace turns one off. Defaults once named the
	* profile of new sessions themselves: `before` is such defaults, read where the kind
	* is not set.
	*/
	function usesOf(value, orNone, before) {
		const given = typeof value === "object" && value !== null ? value : {};
		const uses = {};
		for (const job of JOBS) {
			const id = given[job];
			if (typeof id === "string" && (ID.test(id) || orNone && id === "")) uses[job] = id;
		}
		const old = typeof before === "object" && before !== null ? before : {};
		if (uses.sessions === void 0 && typeof old["profile"] === "string" && ID.test(old["profile"])) uses.sessions = old["profile"];
		return uses;
	}
	/**
	* A profile from whatever was stored, sent or written in the configuration file, or
	* nothing where it has no agent or no usable name. `slug` names one that is kept under
	* its name, as the file keeps them. What is not what it should be is left out.
	*/
	function cleanProfile(value, slug) {
		if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
		const profile = value;
		const id = slug ?? profile["id"];
		const agent = profile["agent"];
		if (typeof id !== "string" || !ID.test(id) || typeof agent !== "string" || agent === "") return null;
		const named = typeof profile["name"] === "string" ? profile["name"].trim() : "";
		if (named === "" && slug === void 0) return null;
		const text = (key, max, pattern) => {
			const given = profile[key];
			return typeof given === "string" && given !== "" && given.length <= max && (!pattern || pattern.test(given)) ? given : void 0;
		};
		const provider = text("provider", 40, /^[a-z0-9][a-z0-9-]*$/);
		const model = text("model", 200);
		const effort = EFFORTS.find((one) => one === profile["effort"]);
		const word = profile["mode"];
		const mode = AGENT_MODES.find((one) => one === word) ?? (typeof word === "string" ? modeFromWord(agent, word) : void 0);
		const view = viewKind(profile["view"]);
		const notes = typeof profile["notes"] === "string" ? profile["notes"] : profile["instructions"];
		return {
			id,
			name: (named === "" ? id : named).slice(0, 60),
			agent,
			...provider ? { provider } : {},
			...model ? { model } : {},
			...effort ? { effort } : {},
			...mode ? { mode } : {},
			...view ? { view } : {},
			...typeof notes === "string" && notes !== "" ? { notes: notes.slice(0, NOTES_MAX) } : {}
		};
	}
	/**
	* The configuration with the profiles and jobs of the configuration file laid over it.
	* A profile of the file takes the place of one of the same name, and is marked as the
	* file's. A job the file names uses the profile it names.
	*/
	function withFile(config, profiles, jobs) {
		const problems = [];
		const table = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
		const agents = agentsOf(config);
		const written = [];
		for (const [slug, raw] of Object.entries(table(profiles))) {
			if (!ID.test(slug)) {
				problems.push(`profiles.${slug}: a profile is named in lower-case letters, digits and hyphens, 40 at most.`);
				continue;
			}
			const profile = cleanProfile(raw, slug);
			if (!profile) {
				problems.push(`profiles.${slug}: it needs an agent.`);
				continue;
			}
			const given = table(raw);
			if (!agents.some((agent) => agent.id === profile.agent)) problems.push(`profiles.${slug}: there is no agent called ${profile.agent}.`);
			for (const [key, allowed] of [
				["effort", EFFORTS.join(", ")],
				["mode", AGENT_MODES.join(", ")],
				["view", "ui, terminal"]
			]) if (given[key] !== void 0 && profile[key] === void 0) problems.push(`profiles.${slug}.${key}: it is one of ${allowed}.`);
			written.push({
				...profile,
				fromFile: true
			});
		}
		const all = [...written, ...config.profiles.filter((one) => !written.some((other) => other.id === one.id))];
		const uses = { ...config.uses };
		const named = [];
		for (const [key, id] of Object.entries(table(jobs))) {
			const job = JOBS.find((one) => one === key);
			if (!job) problems.push(`jobs.${key}: the kinds of work are ${JOBS.join(", ")}.`);
			else if (typeof id !== "string" || id !== "" && !all.some((one) => one.id === id)) problems.push(`jobs.${key}: there is no profile called ${String(id)}.`);
			else {
				if (id === "") delete uses[job];
				else uses[job] = id;
				named.push(job);
			}
		}
		return {
			config: {
				...config,
				profiles: all,
				uses
			},
			jobs: named,
			problems
		};
	}
	/**
	* What is kept of a configuration a view sent: nothing of what the file added. The
	* profiles of the file are the file's to keep, and a job the file names keeps what the
	* user had chosen for it before, for when the file names it no more.
	*/
	function withoutFile(sent, kept, jobs) {
		const uses = { ...sent.uses };
		for (const job of jobs) {
			const before = kept.uses[job];
			if (before === void 0) delete uses[job];
			else uses[job] = before;
		}
		return {
			...sent,
			uses
		};
	}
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
			if (raw?.fromFile === true) continue;
			const profile = cleanProfile(raw);
			if (profile && !profiles.some((one) => one.id === profile.id)) profiles.push(profile);
		}
		const workspaces = {};
		for (const [key, raw] of Object.entries(given["workspaces"] ?? {})) {
			if (typeof raw !== "object" || raw === null) continue;
			const workspace = raw;
			const on = {};
			for (const [id, value] of Object.entries(workspace["enabled"] ?? {})) if (typeof value === "boolean") on[id] = value;
			const defaults = defaultsOf(workspace["defaults"]);
			const uses = usesOf(workspace["uses"], true, workspace["defaults"]);
			if (Object.keys(defaults).length === 0 && Object.keys(on).length === 0 && Object.keys(uses).length === 0) continue;
			workspaces[key] = {
				...Object.keys(defaults).length > 0 ? { defaults } : {},
				...Object.keys(on).length > 0 ? { enabled: on } : {},
				...Object.keys(uses).length > 0 ? { uses } : {}
			};
		}
		return {
			agents,
			custom,
			profiles,
			defaults: defaultsOf(given["defaults"]),
			uses: usesOf(given["uses"], false, given["defaults"]),
			workspaces
		};
	}
	// src/host/launch.ts
	/**
	* What an agent is started with for a profile: the arguments and the variables of its
	* terminal program, and of the program that speaks the protocol for it, in the agent's
	* own words. Whatever of the profile the agent has no word for is left out and named,
	* so that the user can be told; it never stops the agent from starting.
	*
	* Nothing here calls anything.
	*/
	/**
	* Whether an argument can be given to a batch file on Windows, where the application
	* refuses one that is empty or holds a space or a character `cmd` reads as its own.
	*/
	function batchSafe(arg) {
		return arg !== "" && !/[\s"&|<>^%!()]/.test(arg);
	}
	/** Whether a folder is one of Windows', where an agent's program may be a batch file. */
	function onWindows(cwd) {
		return /^[A-Za-z]:[\\/]/.test(cwd) || cwd.startsWith("\\\\");
	}
	function shown(part, profile) {
		if (part === "mode") return profile.mode ? MODE_LABELS[profile.mode] : "";
		if (part === "effort") return profile.effort ? EFFORT_LABELS[profile.effort] : "";
		if (part === "instructions") return "";
		return profile[part] ?? "";
	}
	var NO_WORD = "the agent has no setting for it that is known";
	/** The variables a profile's provider adds, under the agent's own, which win. */
	function envOf(agent, profile) {
		return {
			...(profile?.provider ? catalogueOf(agent.id)?.apply[profile.provider] : void 0)?.env ?? {},
			...agent.env ?? {}
		};
	}
	/** Whether the agent can be told of the profile's provider at all. */
	function providerSkipped(agent, profile) {
		if (!profile.provider || catalogueOf(agent.id)?.apply[profile.provider] !== void 0) return [];
		return [{
			part: "provider",
			value: profile.provider,
			why: NO_WORD
		}];
	}
	/** The arguments the user gave a terminal program that already say which session it opens. */
	var SESSION_FLAGS = /* @__PURE__ */ new Set([
		"-c",
		"--continue",
		"-r",
		"--resume",
		"--session",
		"--session-id",
		"--fork-session"
	]);
	/**
	* The id a new session of an agent's terminal is begun under, where the agent can be
	* given one: a random UUID, as the agents take. Nothing where it cannot.
	*/
	function freshSession(agent) {
		if (catalogueOf(agent.id)?.newId === void 0) return void 0;
		if (agent.tui.args.some((arg) => SESSION_FLAGS.has(arg.split("=")[0] ?? arg))) return void 0;
		const hex = Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16));
		hex[12] = "4";
		hex[16] = (8 + Math.floor(Math.random() * 4)).toString(16);
		const text = hex.join("");
		return `${text.slice(0, 8)}-${text.slice(8, 12)}-${text.slice(12, 16)}-${text.slice(16, 20)}-${text.slice(20)}`;
	}
	/**
	* The arguments and variables of an agent's terminal program for a profile, going on
	* with a conversation or not. With `batch`, an argument the profile adds that a batch
	* file cannot be given is left out, with the rest of its flag. `fresh` is the id a new
	* session is begun under, from `freshSession`, where it is not going on with one.
	*/
	function terminalLaunch(agent, profile, session, batch, fresh) {
		const args = [...agent.tui.args];
		const skipped = [];
		if (profile) {
			const known = catalogueOf(agent.id);
			const flags = known?.flags ?? {};
			const add = (part, group, value) => {
				if (group === void 0) {
					skipped.push({
						part,
						value: shown(part, profile),
						why: NO_WORD
					});
					return;
				}
				const filled = group.map((one) => value === void 0 ? one : one.replace("{value}", value));
				if (batch && !filled.every(batchSafe)) {
					skipped.push({
						part,
						value: shown(part, profile),
						why: "it cannot be written as an argument here"
					});
					return;
				}
				args.push(...filled);
			};
			skipped.push(...providerSkipped(agent, profile));
			if (profile.provider) add("provider", known?.apply[profile.provider]?.tuiArgs ?? []);
			if (profile.model && profile.model !== "default") add("model", flags.model, profile.model);
			if (profile.mode) add("mode", flags.mode?.[profile.mode]);
			if (profile.effort) add("effort", flags.effort?.[profile.effort]);
			if (profile.notes) skipped.push({
				part: "instructions",
				value: "",
				why: "a terminal is given none; they go with a chat's first message"
			});
		}
		args.push(...tuiArgs({
			...agent,
			tui: {
				program: agent.tui.program,
				args: []
			}
		}, session));
		const newId = catalogueOf(agent.id)?.newId;
		if (!session && fresh !== void 0 && newId !== void 0 && /^[A-Za-z0-9-]{1,64}$/.test(fresh)) args.push(...newId.map((part) => part.replace("{session}", fresh)));
		return {
			args,
			env: envOf(agent, profile),
			skipped: dedupe(skipped)
		};
	}
	/** The program that speaks the protocol for an agent, as a profile has it started. */
	function chatLaunch(agent, profile) {
		const acp = agent.acp;
		const applied = profile?.provider ? catalogueOf(agent.id)?.apply[profile.provider] : void 0;
		return {
			command: acp ? {
				program: acp.program,
				args: [...acp.args, ...applied?.acpArgs ?? []]
			} : null,
			env: envOf(agent, profile),
			skipped: profile ? providerSkipped(agent, profile) : []
		};
	}
	function dedupe(skipped) {
		return skipped.filter((one, index) => skipped.findIndex((other) => other.part === one.part) === index);
	}
	/**
	* What of a profile a running agent takes: its model if the agent offers it, and its
	* mode and effort by the first of the agent's words for them that it offers.
	*/
	function chatSettings(agent, profile, offered) {
		const skipped = [];
		const first = (ids, among) => ids.find((id) => among.includes(id));
		let model;
		if (profile.model) {
			if (offered.models.includes(profile.model)) model = profile.model;
			else skipped.push({
				part: "model",
				value: profile.model,
				why: "the agent does not offer it now"
			});
		}
		const pick = (part, ids, among) => {
			const found = first(ids, among);
			if (found === void 0) skipped.push({
				part,
				value: shown(part, profile),
				why: ids.length === 0 ? NO_WORD : among.length === 0 ? "the agent offers no such choice" : "the agent does not offer it now"
			});
			return found;
		};
		const mode = profile.mode ? pick("mode", modeIds(agent.id, profile.mode), offered.modes) : void 0;
		const effort = profile.effort ? pick("effort", effortIds(agent.id, profile.effort), offered.efforts) : void 0;
		return {
			...model !== void 0 ? { model } : {},
			...mode !== void 0 ? { mode } : {},
			...effort !== void 0 ? { effort } : {},
			skipped
		};
	}
	var PART_WORDS = {
		provider: "provider",
		model: "model",
		mode: "mode",
		effort: "effort",
		instructions: "instructions"
	};
	/** What was left out of a profile, as one sentence; nothing where nothing was. */
	function skippedNote(profile, skipped) {
		if (skipped.length === 0) return void 0;
		const parts = skipped.map((one) => `its ${PART_WORDS[one.part]}${one.value ? ` (${one.value})` : ""}: ${one.why}`);
		return `Not applied from the profile ${profile.name}: ${parts.join("; ")}.`;
	}
	/**
	* What a profile can be set to, for each agent and each of its providers, by
	* `<agent>|<provider>`: the models the agent last offered, or else the ones known
	* beforehand, and the efforts and modes the agent has a word for.
	*/
	function profileLists(agents, offers) {
		const lists = {};
		for (const agent of agents) {
			const known = catalogueOf(agent.id);
			const providers = known?.providers ?? [];
			const efforts = EFFORTS.filter((effort) => effortIds(agent.id, effort).length > 0 || known?.flags.effort?.[effort] !== void 0);
			const modes = AGENT_MODES.filter((mode) => modeIds(agent.id, mode).length > 0 || known?.flags.mode?.[mode] !== void 0);
			const newest = Object.entries(offers).filter(([key]) => key.startsWith(`${agent.id}|`)).sort(([, one], [, other]) => other.at - one.at)[0]?.[1];
			for (const provider of ["", ...providers]) {
				const same = provider === "" ? providers[0] : provider === providers[0] ? "" : void 0;
				const cached = offers[`${agent.id}|${provider}`] ?? (same !== void 0 ? offers[`${agent.id}|${same}`] : void 0) ?? (known?.providerInModel ? newest : void 0);
				let models = cached?.models ?? known?.models[provider === "" ? providers[0] ?? "" : provider] ?? [];
				if (known?.providerInModel && provider !== "") models = models.filter((model) => model.id.startsWith(`${provider}/`));
				lists[`${agent.id}|${provider}`] = {
					models,
					efforts,
					modes,
					...cached ? { at: cached.at } : {}
				};
			}
		}
		return lists;
	}
	// src/host/apply.ts
	/**
	* Setting a running agent to what a profile names: its mode, its effort and its model,
	* each where the agent offers it. A chat does this as its session begins, and so does a
	* run that has no view; both do it here, so that they do it alike.
	*/
	function messageOf$6(error) {
		return error instanceof Error ? error.message : String(error);
	}
	/**
	* Sets one of the three on the agent, the way the agent has it set, and keeps what the
	* conversation says is in force in step.
	*/
	async function setOne(client, session, conv, what, value) {
		const source = conv.sources[what];
		try {
			if (source !== void 0) {
				const options = await client.setConfig(session, source, value);
				if (options) conv.config(options);
			} else if (what === "mode") await client.setMode(session, value);
			else if (what === "model") await client.setModel(session, value);
			else throw new lume.LumeError(ERRORS.unknown, "This agent has no such choice.");
		} catch (error) {
			if (error instanceof lume.LumeError) throw error;
			throw new lume.LumeError(ERRORS.protocol, `The agent did not take that: ${messageOf$6(error)}`);
		}
		conv.offer[what] = value;
		conv.offerChanged = true;
	}
	/**
	* Sets what a profile names on the agent. Gives what was left out, with why, or null
	* where it was no longer wanted by the time it was done.
	*/
	async function applyProfile(a) {
		const offer = a.conv.offer;
		const wanted = chatSettings(a.agent, a.profile, {
			models: offer.models.map((one) => one.id),
			modes: offer.modes.map((one) => one.id),
			efforts: offer.efforts.map((one) => one.id)
		});
		const skipped = [...a.before, ...wanted.skipped];
		const order = [
			"mode",
			"effort",
			"model"
		];
		const failed = /* @__PURE__ */ new Set();
		for (const what of order) {
			const value = wanted[what];
			if (value === void 0 || a.conv.offer[what] === value) continue;
			try {
				await setOne(a.client, a.session, a.conv, what, value);
			} catch (error) {
				if (!a.live()) return null;
				failed.add(what);
				skipped.push({
					part: what,
					value,
					why: `the agent did not take it (${messageOf$6(error)})`
				});
			}
			if (!a.live()) return null;
		}
		for (const what of order) {
			const value = wanted[what];
			const now = a.conv.offer[what];
			if (value !== void 0 && now !== value && !failed.has(what)) skipped.push({
				part: what,
				value,
				why: `the agent uses ${now ?? "its own"} with the rest of these settings`
			});
		}
		return skipped;
	}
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
	// src/host/tokens.ts
	function count(value) {
		return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : void 0;
	}
	function record$2(value) {
		return typeof value === "object" && value !== null && !Array.isArray(value) ? value : null;
	}
	/** Keeps the counts that are there, under our names. */
	function tokens(pairs) {
		const out = {};
		for (const [key, value] of pairs) {
			const n = count(value);
			if (n !== void 0) out[key] = n;
		}
		return Object.keys(out).length > 0 ? out : void 0;
	}
	/** The protocol's split of a turn's tokens. */
	function fromUsage(usage) {
		return tokens([
			["input", usage["inputTokens"]],
			["cacheRead", usage["cachedReadTokens"]],
			["cacheWrite", usage["cachedWriteTokens"]],
			["output", usage["outputTokens"]],
			["thought", usage["thoughtTokens"]],
			["total", usage["totalTokens"]]
		]);
	}
	/** The same split, as `_meta.quota.token_count` words it. */
	function fromQuota(counted) {
		return tokens([
			["input", counted["inputTokens"]],
			["cacheRead", counted["cachedInputTokens"]],
			["cacheWrite", counted["cachedWriteTokens"]],
			["output", counted["outputTokens"]],
			["thought", counted["reasoningOutputTokens"]],
			["total", counted["totalTokens"]]
		]);
	}
	/** A total where the agent gave none: the parts, which do not overlap where it gives them all. */
	function totalOf(given) {
		return given.total ?? (given.input ?? 0) + (given.cacheRead ?? 0) + (given.cacheWrite ?? 0) + (given.output ?? 0);
	}
	/** What the answer to a prompt says the turn took. */
	function tookOf(answer) {
		const given = record$2(answer);
		if (!given) return {};
		const usage = record$2(given["usage"]);
		const quota = record$2(record$2(given["_meta"])?.["quota"]);
		const counted = record$2(quota?.["token_count"]);
		const turn = (usage ? fromUsage(usage) : void 0) ?? (counted ? fromQuota(counted) : void 0);
		const models = [];
		for (const one of Array.isArray(quota?.["model_usage"]) ? quota["model_usage"] : []) {
			const row = record$2(one);
			const model = row?.["model"];
			const split = record$2(row?.["token_count"]);
			if (typeof model !== "string" || model === "" || !split) continue;
			const total = totalOf(fromQuota(split) ?? {});
			if (total > 0) models.push({
				model,
				total
			});
		}
		return {
			...turn ? { tokens: turn } : {},
			...models.length > 0 ? { models } : {}
		};
	}
	/** Two counts of tokens together; a count only one of them has is kept as it is. */
	function addTokens(a, b) {
		if (!a) return b;
		const out = {};
		for (const key of [
			"input",
			"cacheRead",
			"cacheWrite",
			"output",
			"thought",
			"total"
		]) {
			const x = a[key];
			const y = b[key];
			if (x !== void 0 || y !== void 0) out[key] = (x ?? 0) + (y ?? 0);
		}
		return out;
	}
	/** Two tallies by model together, largest first. */
	function addModels(a, b) {
		const all = /* @__PURE__ */ new Map();
		for (const one of [...a ?? [], ...b]) all.set(one.model, (all.get(one.model) ?? 0) + one.total);
		return [...all].map(([model, total]) => ({
			model,
			total
		})).sort((x, y) => y.total - x.total);
	}
	var CAPABILITIES = {
		fs: {
			readTextFile: false,
			writeTextFile: false
		},
		terminal: false,
		auth: { terminal: true },
		session: {
			configOptions: { boolean: {} },
			compaction: {}
		}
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
		/** Whether the agent keeps a title the user gives a session. */
		get canTitle() {
			const title = this.info?.agentCapabilities?.sessionCapabilities?.title;
			return title !== void 0 && title !== null;
		}
		/** Gives a session the user's title, which the agent keeps in place of its own. */
		async setTitle(session, title) {
			const params = {
				sessionId: session,
				title
			};
			await this.rpc.request("session/set_title", params);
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
		/**
		* One page of the sessions the agent knows of, latest first: in a folder, or in every
		* folder where none is named. `cursor` is the `next` of the page before.
		*/
		async listSessions(cwd, cursor) {
			const params = {
				...cwd !== void 0 ? { cwd } : {},
				...cursor !== void 0 ? { cursor } : {}
			};
			const answer = await this.rpc.request("session/list", params);
			const sessions = (Array.isArray(answer?.sessions) ? answer.sessions : []).filter((one) => typeof one === "object" && one !== null && typeof one.sessionId === "string" && typeof one.cwd === "string");
			const next = answer?.nextCursor;
			return {
				sessions: [...sessions].sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "")),
				...typeof next === "string" && next !== "" ? { next } : {}
			};
		}
		async prompt(session, prompt) {
			const params = {
				sessionId: session,
				prompt
			};
			const answer = await this.rpc.request("session/prompt", params);
			return {
				reason: answer?.stopReason ?? "end_turn",
				...tookOf(answer)
			};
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
	/** A compaction's state as the agent names it; one this plugin does not know is under way. */
	function compactStatusOf(status) {
		if (status === "completed") return "done";
		if (status === "failed") return "failed";
		if (status === "cancelled") return "stopped";
		return "running";
	}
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
	/**
	* Whether a tool call starts a subagent: it says it started a session of its own, or it
	* was given the kind of subagent to start, as Claude Code's Task is.
	*/
	function startsSubagent(fields) {
		if ((fields.content ?? []).some((piece) => piece?.type === "session")) return true;
		const input = fields.rawInput;
		return typeof input === "object" && input !== null && typeof input["subagent_type"] === "string";
	}
	/** The tool's own name, where the agent says it: Claude Code's "Bash", "Read", "Grep". */
	function toolNameOf(fields) {
		const meta = fields._meta;
		const own = typeof meta === "object" && meta !== null ? meta["claudeCode"] : void 0;
		const name = typeof own === "object" && own !== null ? own["toolName"] : void 0;
		return typeof name === "string" && name !== "" ? cut(name, 60) : void 0;
	}
	/** The command a shell tool was given and what it is for, from what it was given. */
	function commandOf(raw) {
		if (typeof raw !== "object" || raw === null) return void 0;
		const fields = raw;
		const command = fields["command"] ?? fields["cmd"];
		const line = typeof command === "string" ? command : Array.isArray(command) && command.every((part) => typeof part === "string") ? command.join(" ") : void 0;
		if (line === void 0 || line.trim() === "") return void 0;
		const about = fields["description"];
		return {
			command: cut(line, INPUT_MAX),
			...typeof about === "string" && about.trim() !== "" ? { about: cut(about, 400) } : {}
		};
	}
	/** The subagent call a tool ran under, as the block id of that call, where the agent says. */
	function parentOf(fields) {
		const meta = fields._meta;
		const own = typeof meta === "object" && meta !== null ? meta["claudeCode"] : void 0;
		const parent = typeof own === "object" && own !== null ? own["parentToolUseId"] : void 0;
		return typeof parent === "string" && parent !== "" ? `t:${parent}` : void 0;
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
		/** The title the user gave the conversation: the agent's own titles do not replace it. */
		named = null;
		/** The agent's latest title, which is shown again once the user's is taken away. */
		agentTitle;
		/**
		* Whether the agent is giving the conversation again from its start: what it gives
		* comes all at once, so how long a tool or a thought took is not known.
		*/
		givenAgain = false;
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
				case "compaction_update":
				case "compaction_summary_chunk":
					this.compaction(update, now);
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
					if (typeof title === "string" && title.trim() !== "") this.agentSaid(title);
					return;
				}
				case "usage_update": {
					const told = update;
					const usage = { ...this.offer.usage };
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
		/** Ends the block that is being written, and nothing else: what still runs is left so. */
		finishWriting(now) {
			this.finish(now);
		}
		/**
		* Takes these blocks as the conversation now stands, from the agent giving it again: a
		* block that is as it was stays as it is, and only what changed or was added is sent
		* on. They are numbered as this conversation numbers them, so that a conversation given
		* again ends as the earlier giving did, plus what came after; one whose blocks are not
		* so, as after the agent shortened it, is shown again whole.
		*
		* How long something took is not in what is given again: it is counted from when a
		* tool was first seen running here. Says whether anything changed.
		*/
		adopt(given, now) {
			const prefix = this.blocks.every((block, index) => given[index]?.id === block.id);
			let changed = !prefix;
			if (!prefix) this.reset();
			this.writing = null;
			for (const block of given) {
				const before = this.find(block.id);
				const next = this.timed(block, before, now);
				if (before !== void 0 && sameBlock(before, next)) continue;
				this.put(next);
				changed = true;
			}
			for (const block of given) {
				const number = Number(/^b(\d+)$/.exec(block.id)?.[1] ?? 0);
				if (number > this.serial) this.serial = number;
			}
			return changed;
		}
		/** A block given again, with the times this conversation counted in place of the given ones. */
		timed(block, before, now) {
			if (block.t === "think") {
				const { ms: _ms, ...rest } = block;
				const kept = before?.t === "think" ? before.ms : void 0;
				return kept !== void 0 ? {
					...rest,
					ms: kept
				} : rest;
			}
			if (block.t !== "tool") return block;
			const { ms: _ms, sub, ...rest } = block;
			const old = before?.t === "tool" ? before : void 0;
			const running = block.status === "run" || block.status === "pending";
			if (running && !this.started.has(block.id)) this.started.set(block.id, now);
			let ms = old?.ms;
			if (!running && old !== void 0 && (old.status === "run" || old.status === "pending")) {
				const since = this.started.get(block.id);
				if (since !== void 0) ms = Math.max(0, now - since);
			}
			if (!running) this.started.delete(block.id);
			const at = old?.sub?.at ?? (sub !== void 0 ? now : void 0);
			return {
				...rest,
				...ms !== void 0 ? { ms } : {},
				...sub !== void 0 && at !== void 0 ? { sub: {
					...sub,
					at
				} } : {}
			};
		}
		/** The turn is over: nothing is being written any more, and nothing still runs. */
		/** A title of the agent's, which is shown unless the user gave the conversation one. */
		agentSaid(title) {
			this.agentTitle = title;
			if (this.named !== null || this.offer.title === title) return;
			this.offer.title = title;
			this.offerChanged = true;
		}
		/** Gives the conversation the user's title, or takes it away for the agent's. */
		name(title) {
			this.named = title;
			const shown = title ?? this.agentTitle;
			if (shown === this.offer.title) return;
			if (shown === void 0) delete this.offer.title;
			else this.offer.title = shown;
			this.offerChanged = true;
		}
		/** What a finished turn took, where the agent said: the turn's own, and all turns' together. */
		took(took) {
			if (!took.tokens && !took.models) return;
			const usage = { ...this.offer.usage };
			if (took.tokens) {
				usage.turn = took.tokens;
				usage.spent = addTokens(usage.spent, took.tokens);
			}
			if (took.models) usage.models = addModels(usage.models, took.models);
			this.offer.usage = usage;
			this.offerChanged = true;
		}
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
			else if (block.t === "think") {
				const ms = this.givenAgain ? void 0 : Math.max(0, now - writing.since);
				this.put({
					id: block.id,
					t: "think",
					text: block.text,
					...ms !== void 0 ? { ms } : {}
				});
			}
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
		/** A compaction of the agent's context: its state, its whole summary, or more of it. */
		compaction(fields, now) {
			if (typeof fields.compactionId !== "string" || fields.compactionId === "") return;
			const id = `c:${fields.compactionId}`;
			const before = this.find(id);
			const known = before?.t === "compact" ? before : null;
			if (!known) this.finish(now);
			let md = known?.md ?? "";
			if (fields.sessionUpdate === "compaction_summary_chunk") md += textOf(fields.content);
			else if (Array.isArray(fields.summary)) md = fields.summary.map(textOf).join("");
			const status = fields.sessionUpdate === "compaction_update" ? compactStatusOf(fields.status) : known?.status ?? "running";
			const error = typeof fields.error === "string" && fields.error !== "" ? fields.error : known?.error;
			this.put({
				id,
				t: "compact",
				status,
				md,
				...error !== void 0 ? { error } : {}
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
			const ms = done && since !== void 0 && !this.givenAgain ? Math.max(0, now - since) : known?.ms;
			const sub = known?.sub ?? (startsSubagent(fields) ? { at: since ?? now } : void 0);
			const parent = known?.parent ?? parentOf(fields);
			const name = toolNameOf(fields) ?? known?.name;
			const shell = fields.rawInput !== void 0 ? commandOf(fields.rawInput) : void 0;
			const command = shell?.command ?? known?.command;
			const about = shell ? shell.about : known?.about;
			this.put({
				id,
				t: "tool",
				title: (typeof fields.title === "string" && fields.title !== "" ? fields.title : known?.title) ?? "Tool",
				kind: fields.kind ? kindOf(fields.kind) : known?.kind ?? "other",
				status,
				locations: fields.locations ? locationsOf(fields.locations) : known?.locations ?? [],
				parts: fields.content ? partsOf(fields.content) : known?.parts ?? [],
				...ms !== void 0 ? { ms } : {},
				...input !== void 0 ? { input } : {},
				...name !== void 0 ? { name } : {},
				...command !== void 0 ? { command } : {},
				...about !== void 0 ? { about } : {},
				...sub !== void 0 ? { sub } : {},
				...parent !== void 0 && parent !== id ? { parent } : {}
			});
			if (done) this.started.delete(id);
		}
	};
	/** Whether two blocks show the same. */
	function sameBlock(one, other) {
		return one === other || JSON.stringify(one) === JSON.stringify(other);
	}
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
		if (block.t === "compact" && block.status === "running") return {
			...block,
			status: "stopped"
		};
		return block;
	}
	// src/host/holders.ts
	/**
	* The pane that has each of an agent's sessions, by the session. A terminal comes before
	* a chat: the chat is then the second copy. A chat that follows a session has nothing,
	* and `self` (the chat that asks) is left out.
	*/
	function holdersOf(agent, chats, terminals, self) {
		const held = /* @__PURE__ */ new Map();
		for (const one of chats) {
			if (one.agent !== agent || one.follows || one.chat === self || held.has(one.session)) continue;
			held.set(one.session, {
				kind: "chat",
				chat: one.chat,
				...one.panes[0] !== void 0 ? { pane: one.panes[0] } : {},
				...one.title ? { title: one.title } : {}
			});
		}
		for (const one of terminals) {
			if (one.agent !== agent) continue;
			if (held.get(one.session)?.kind === "terminal") continue;
			held.set(one.session, {
				kind: "terminal",
				pane: one.pane,
				...one.title ? { title: one.title } : {}
			});
		}
		return held;
	}
	/**
	* The terminals that came to a session another pane already has: another terminal, or
	* a chat that has it itself. `since` says when each terminal came to its session; the
	* later of two is the second copy.
	*/
	function twiceOpen(chats, terminals, since) {
		const found = [];
		for (const one of terminals) {
			const otherTerminal = terminals.find((other) => other.pane !== one.pane && other.agent === one.agent && other.session === one.session && (since(other.pane) < since(one.pane) || since(other.pane) === since(one.pane) && other.pane < one.pane));
			if (otherTerminal) {
				found.push({
					agent: one.agent,
					session: one.session,
					pane: one.pane,
					other: otherTerminal.pane,
					otherKind: "terminal"
				});
				continue;
			}
			const chat = chats.find((other) => !other.follows && other.agent === one.agent && other.session === one.session);
			const pane = chat?.panes[0];
			if (chat && pane !== void 0) found.push({
				agent: one.agent,
				session: one.session,
				pane: one.pane,
				other: pane,
				otherKind: "chat"
			});
		}
		return found;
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
	function messageOf$5(error) {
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
	* program's environment. With `machine`, a distribution of WSL, the program runs there
	* and `cwd` is a folder there.
	*/
	async function openLink(agent, cwd, env, machine, on) {
		const command = agent.acp;
		if (!command) throw new LinkFailure("not_found", `${agent.label} has no program that speaks the protocol`);
		let spawned = null;
		let program = command.program;
		let denied = false;
		for (const name of [command.program, ...agent.acpFallbacks ?? []]) try {
			spawned = await lume.process.spawn(name, [...command.args], {
				cwd,
				...Object.keys(env).length > 0 ? { env: { ...env } } : {},
				...machine === void 0 ? {} : { machine }
			});
			program = name;
			break;
		} catch (error) {
			const code = codeOf$2(error);
			if (code === "denied") denied = true;
			else if (code === "machine_not_allowed") throw new LinkFailure("machine", messageOf$5(error), "", error);
			else if (code !== "not_found" && code !== "program_missing") throw new LinkFailure("failed", messageOf$5(error), "", error);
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
				if (!stopped) client.close(`it could not be written to: ${messageOf$5(error)}`);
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
			throw new LinkFailure("greeting", messageOf$5(error), tail.trim(), error);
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
	/** How far the agent's clock may be from this one's, in milliseconds. */
	var CLOCK_SLACK_MS = 2e3;
	/** Whether a conversation the agent last changed at `updated` went on since `started`. */
	function wentOnSince(updated, started) {
		const at = typeof updated === "string" ? Date.parse(updated) : NaN;
		return Number.isFinite(at) && at >= started - CLOCK_SLACK_MS;
	}
	function messageOf$4(error) {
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
					throw new SignIn(methods, messageOf$4(failure));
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
				const latest = (await ask(() => client.listSessions(cwd))).sessions[0];
				if (want.terminalStarted === void 0) {
					session = latest?.sessionId;
					if (!session) note = "No earlier conversation of this agent was found in this folder, so this one is new.";
				} else if (latest && wentOnSince(latest.updatedAt, want.terminalStarted)) session = latest.sessionId;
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
					failed = messageOf$4(error);
					return null;
				}
			};
			const load = async (id) => {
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
					host.session(error instanceof SignIn ? want.session : void 0);
					host.conv.restore(copy);
					if (error instanceof SignIn) throw error;
					failed = messageOf$4(error);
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
				if (setup !== null && how === "resume" && !had) note = `${want.label} goes on with the conversation, but cannot give what was said in it before.`;
				if (setup === null) {
					if (failed !== "" && want.fromTerminal && !had) note = `${want.label} did not give the terminal's conversation (${failed}), so this one is new. Nothing may have been said in it yet.`;
					else if (failed !== "") note = `The earlier conversation could not be opened again (${failed}), so this one is new.`;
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
	/** How often a followed session is looked at for changes. */
	var FOLLOW_MS = 1500;
	/** The least time between two readings of a followed session: some agents start a program for each. */
	var READ_GAP_MS = 2e3;
	/** How long after a followed session last changed its agent is taken to be at work. */
	var BUSY_MS = 8e3;
	/** How long a turn that is stopped for another session is given to end by itself. */
	var STOP_WAIT_MS = 3e3;
	function following(pane, title) {
		return {
			pane,
			title,
			busy: false,
			waiting: false,
			ended: false,
			problem: void 0,
			seen: void 0,
			readAt: 0,
			changedAt: 0,
			timer: null,
			reading: false,
			due: false
		};
	}
	/** A distribution's name, from its machine's id: `wsl:me@Ubuntu` is Ubuntu. */
	function machineName(machine) {
		return machine.replace(/^wsl:/, "").replace(/^[^@]*@/, "");
	}
	function fail$3(code, message, data) {
		throw new lume.LumeError(code, message, data);
	}
	function codeOf$1(error) {
		return error instanceof lume.LumeError ? String(error.code) : "";
	}
	function messageOf$3(error) {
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
		/** First messages for conversations that have yet to be opened, by the name each goes by. */
		kicks = /* @__PURE__ */ new Map();
		serial = 0;
		constructor(env) {
			this.env = env;
		}
		/** A view starts, or comes back: it is given its conversation whole. */
		async open(state, instance) {
			const wanted = typeof state?.chat === "string" && /^[a-z0-9]{6,24}$/.test(state.chat) ? state.chat : this.newId();
			let chat = this.chats.get(wanted);
			if (!chat) {
				const shared = state?.fromTerminal === true ? void 0 : this.liveWith(state?.agent, state?.session);
				if (shared) {
					this.attach(shared, instance);
					return this.snapshot(shared);
				}
				chat = this.make(wanted);
				this.chats.set(wanted, chat);
				await this.restore(chat, state ?? {});
				const kick = typeof state?.kick === "string" ? this.kicks.get(state.kick) : void 0;
				if (kick && typeof state?.kick === "string") {
					this.kicks.delete(state.kick);
					chat.kick = kick;
				}
				if (state?.fromTerminal !== true && chat.agent && chat.session) {
					const hold = await this.terminalWith(chat.agent.id, chat.session);
					if (hold) {
						chat.follow = following(hold.pane, hold.title);
						chat.kick = null;
					}
				}
			} else if (state?.fromTerminal === true && chat.follow) this.goOn(chat, state.session);
			else if (state?.fromTerminal === true && !chat.running) {
				chat.fromTerminal = true;
				chat.terminalStarted = state.terminalStarted;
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
					this.env.changed?.();
				});
			}, LINGER_MS);
		}
		/**
		* Gives a conversation the user's title, by its id, or takes it away for the agent's.
		* Where the agent keeps titles, it is given the title too, and lists the session by it;
		* the answer says whether it was. A title taken away stays with the agent.
		*/
		async rename(id, title) {
			const chat = this.chats.get(id);
			if (!chat) fail$3(ERRORS.noSession, "There is no such conversation.");
			chat.conv.name(title);
			this.touch(chat);
			const client = chat.running?.client;
			if (title === null || !chat.session || chat.follow !== null || !client?.canTitle) return false;
			try {
				await client.setTitle(chat.session, title);
				return true;
			} catch {
				return false;
			}
		}
		of(instance) {
			const id = this.shown.get(instance);
			const chat = id === void 0 ? void 0 : this.chats.get(id);
			if (!chat) fail$3(ERRORS.noSession, "This view has no conversation yet.");
			return chat;
		}
		/** Every conversation's program is stopped and its blocks written, as the plugin stops. */
		shutdown() {
			for (const chat of this.chats.values()) {
				this.save(chat);
				this.stop(chat, "the plugin was stopped");
			}
		}
		/**
		* Holds a first message for a conversation that is about to be opened under `kick`:
		* it is said as soon as that conversation's agent is ready, and `done` is told.
		*/
		expect(kick, text, done) {
			this.kicks.set(kick, {
				text,
				done,
				gone: false
			});
		}
		/** Nobody waits for a first message any more: it is not said if it has not been. */
		forget(kick) {
			const held = this.kicks.get(kick);
			if (held) held.gone = true;
			this.kicks.delete(kick);
			for (const chat of this.chats.values()) if (chat.kick && chat.kick === held) chat.kick = null;
		}
		/** What is told of a conversation, or null where it is not open. */
		about(id) {
			const chat = this.chats.get(id);
			if (!chat) return null;
			return {
				...chat.agent ? {
					agent: chat.agent.id,
					label: chat.agent.label
				} : {},
				...chat.conv.offer.title ? { title: chat.conv.offer.title } : {},
				...chat.conv.named !== null ? { named: true } : {},
				...chat.cwd ? { cwd: chat.cwd } : {},
				busy: chat.phase === "working" || chat.phase === "starting" || chat.follow?.busy === true,
				ready: chat.phase === "ready" && chat.running !== null && chat.follow === null
			};
		}
		/** How a conversation stands, for the sessions other plugins are told of; null where it is not open. */
		status(id) {
			const chat = this.chats.get(id);
			if (!chat) return null;
			return {
				phase: chat.follow && chat.phase === "ready" ? chat.follow.busy ? "working" : "ready" : chat.phase,
				questions: chat.answers.size,
				...chat.turnEndedAt === void 0 ? {} : { turnEndedAt: chat.turnEndedAt },
				...chat.profile?.provider ? { provider: chat.profile.provider } : {},
				blocks: chat.conv.blocks
			};
		}
		/** Whether a conversation's running agent can list its sessions. */
		lists(id) {
			const chat = this.chats.get(id);
			return chat !== void 0 && chat.running !== null && chat.canList;
		}
		/** Says something in a conversation, by its id. */
		sendTo(id, text) {
			const chat = this.chats.get(id);
			if (!chat) fail$3(ERRORS.noSession, "That conversation is not open.");
			this.sendIn(chat, { text });
		}
		async send(instance, args) {
			this.sendIn(this.of(instance), args);
		}
		/** Says something in a conversation, whichever of its views, or none, it came from. */
		sendIn(chat, args) {
			const running = chat.running;
			if (chat.follow) fail$3(ERRORS.inUse, "A terminal has this session: say it there, or take the session over first.", {
				...chat.follow.pane !== void 0 ? { pane: chat.follow.pane } : {},
				kind: "terminal"
			});
			if (chat.phase === "working") fail$3(ERRORS.busy, "The agent is still working on the last message.");
			if (!running || chat.phase !== "ready" || !chat.session) fail$3(ERRORS.notRunning, "The agent is not running.");
			const text = typeof args.text === "string" ? args.text : "";
			const atts = Array.isArray(args.atts) ? args.atts.slice(0, 20) : [];
			if (text.trim() === "" && atts.length === 0) return;
			const prompt = [];
			const notes = chat.notesDue ? chat.profile?.notes : void 0;
			chat.notesDue = false;
			if (notes) prompt.push({
				type: "text",
				text: `${notes.trimEnd()}\n\n`
			});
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
			if (notes) chat.conv.note(`The instructions of the profile ${chat.profile?.name ?? ""} go with this message.`, "info", now);
			chat.conv.user(text, shownAtts, now);
			chat.phase = "working";
			chat.since = now;
			this.touch(chat);
			const session = chat.session;
			const run = chat.run;
			running.client.prompt(session, prompt).then(({ reason, ...took }) => {
				if (chat.run !== run) return;
				const at = Date.now();
				chat.conv.took(took);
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
				if (!(error instanceof RpcFailure && error.code === -32e3)) chat.conv.note(`The agent could not finish: ${messageOf$3(error)}`, "error", at);
				this.settle(chat);
			});
		}
		cancel(instance) {
			this.cancelIn(this.of(instance));
		}
		cancelIn(chat) {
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
			if (!answer) fail$3(ERRORS.unknown, "That question is no longer open.");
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
			if (!running || !chat.session) fail$3(ERRORS.notRunning, "The agent is not running.");
			await setOne(running.client, chat.session, chat.conv, what, value);
			if (what === "model" && chat.agent) this.env.recent?.picked(chat.agent.id, value);
			this.touch(chat);
			this.tellOffer(chat);
		}
		/** Another agent or profile for the view: the conversation starts over with it. */
		async choose(instance, agent, profile) {
			const chat = this.of(instance);
			const config = await this.env.config();
			const picked = profileOf(config, profile);
			const wanted = picked?.agent ?? agent;
			const def = agentsOf(config).find((one) => one.id === wanted);
			if (!def) fail$3(ERRORS.unknown, "There is no such agent.");
			this.stop(chat, "another agent was chosen");
			this.stopFollow(chat);
			chat.agent = def;
			chat.profile = picked;
			chat.signIn = null;
			chat.signInWith = void 0;
			chat.session = void 0;
			chat.notesDue = false;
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
			if (!chat.agent) fail$3(ERRORS.unknown, "No agent was chosen.");
			this.again(chat, fresh, "the conversation was started again");
		}
		/** Sets one of the agent's own options that is not its mode, model or effort. */
		async setOption(instance, id, value) {
			const chat = this.of(instance);
			const running = chat.running;
			if (!running || !chat.session) fail$3(ERRORS.notRunning, "The agent is not running.");
			const option = chat.conv.offer.options.find((one) => one.id === id);
			if (!option) fail$3(ERRORS.unknown, "This agent has no such option.");
			if (!(option.type === "boolean" ? typeof value === "boolean" : typeof value === "string" && (option.choices ?? []).some((choice) => choice.id === value))) fail$3("invalid", `That is not a value ${option.name} takes.`);
			let options;
			try {
				options = await running.client.setConfig(chat.session, id, value);
			} catch (error) {
				fail$3(ERRORS.protocol, `The agent did not take that: ${messageOf$3(error)}`);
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
			if (!agent?.acp || !known || !method) fail$3(ERRORS.unknown, "That way of signing in is not offered any more.");
			if (byAgent(method)) {
				const running = chat.running;
				if (running && chat.phase === "ready") {
					try {
						await running.client.authenticate(method.id);
					} catch (error) {
						fail$3(ERRORS.signIn, `Signing in did not work: ${messageOf$3(error)}`);
					}
					chat.conv.note("Signed in.", "info", Date.now());
					this.touch(chat);
					return null;
				}
				chat.signInWith = method.id;
				this.again(chat, false, "the user signs in");
				return null;
			}
			if (chat.phase === "working") fail$3(ERRORS.busy, "The agent is working. Stop it first, or wait.");
			if (!chat.cwd) fail$3(ERRORS.noFolder, "There is no folder to work in.");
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
				title: `${agent.label}: ${method.name}`.slice(0, 80),
				...chat.machine ? { machine: chat.machine } : {}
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
			if (!chat.agent || !chat.cwd) fail$3(ERRORS.notRunning, "There is no agent to show in a terminal.");
			if (chat.follow) fail$3(ERRORS.inUse, "A terminal has this session already.", {
				...chat.follow.pane !== void 0 ? { pane: chat.follow.pane } : {},
				kind: "terminal"
			});
			if (chat.phase === "working") fail$3(ERRORS.busy, "The agent is working. Stop it first, or wait.");
			await this.save(chat);
			this.stop(chat, "the conversation moved to a terminal");
			chat.phase = "choose";
			return {
				chat: chat.id,
				agent: chat.agent,
				profile: chat.profile,
				cwd: chat.cwd,
				...chat.machine ? { machine: chat.machine } : {},
				...chat.session && canResume(chat.agent) && chat.conv.blocks.some((block) => block.t === "user") ? { session: chat.session } : {}
			};
		}
		/** One page of the sessions the chat's agent keeps, each with where it is open now. */
		async sessions(instance, scope, cursor) {
			const chat = this.of(instance);
			const agent = chat.agent;
			const running = chat.running;
			if (!agent || !running) fail$3(ERRORS.notRunning, "The agent is not running.");
			if (!running.client.canList) fail$3(ERRORS.unknown, `${agent.label} cannot list its sessions.`);
			const folder = scope === "folder" ? chat.cwd : void 0;
			let page;
			try {
				page = await running.client.listSessions(folder, cursor);
			} catch (error) {
				fail$3(ERRORS.protocol, `${agent.label} did not list its sessions: ${messageOf$3(error)}`);
			}
			const held = holdersOf(agent.id, await this.holds(), await this.terminalsOf(agent.id), chat.id);
			return {
				rows: page.sessions.map((one) => {
					const holder = held.get(one.sessionId);
					return {
						id: one.sessionId,
						cwd: one.cwd,
						...typeof one.title === "string" && one.title.trim() !== "" ? { title: one.title.trim().slice(0, 200) } : {},
						...typeof one.updatedAt === "string" ? { updatedAt: one.updatedAt } : {},
						...one.sessionId === chat.session ? { current: true } : {},
						...holder ? { holder } : {}
					};
				}),
				...page.next !== void 0 ? { next: page.next } : {},
				...folder !== void 0 ? { folder } : {}
			};
		}
		/**
		* Opens one of the agent's sessions in the chat. One that another chat has is shown
		* from that chat: its id is given back for the view to go to. One that a terminal has is
		* only followed. Any other is opened in the chat's place, its agent giving it again.
		* `stop` lets a turn that is under way be stopped for it.
		*
		* A chat that other views show as well stays as it is for them: the view is given a
		* chat of its own for the other session, whose id it goes to.
		*/
		async openPast(instance, session, cwd, how, stop) {
			const chat = this.of(instance);
			const agent = chat.agent;
			if (!agent) fail$3(ERRORS.notRunning, "No agent was chosen.");
			if (!/^[A-Za-z0-9._:-]{1,128}$/.test(session) || cwd === "") fail$3("invalid", "That is not a session of the agent's.");
			if (session === chat.session && chat.follow === null === (how !== "follow")) return {};
			const alone = [...chat.views].every((view) => view === instance);
			const held = holdersOf(agent.id, await this.holds(), await this.terminalsOf(agent.id), chat.id).get(session);
			if (held?.kind === "chat") {
				if (held.chat === void 0) return {};
				if (alone) await this.stopTurn(chat, stop);
				return { chat: held.chat };
			}
			if (how === "share") fail$3(ERRORS.unknown, "That session is not open in another chat any more.");
			if (held?.kind === "terminal" && how !== "follow") fail$3(ERRORS.inUse, "A terminal has that session: go to it, or follow it here.", {
				...held.pane !== void 0 ? { pane: held.pane } : {},
				kind: "terminal"
			});
			if (!alone) {
				const own = this.make(this.newId());
				own.agent = agent;
				own.profile = chat.profile;
				own.machine = chat.machine;
				own.loaded = true;
				this.takeSession(own, session, cwd);
				if (held?.kind === "terminal") own.follow = following(held.pane, held.title);
				this.chats.set(own.id, own);
				this.attach(own, instance);
				this.start(own);
				return { chat: own.id };
			}
			await this.stopTurn(chat, stop);
			if (held?.kind === "terminal") this.enterFollow(chat, session, cwd, held.pane, held.title);
			else this.switchTo(chat, session, cwd);
			return {};
		}
		/** The pane of the terminal whose session a view's chat follows, while one has it. */
		followed(instance) {
			const id = this.shown.get(instance);
			return (id === void 0 ? void 0 : this.chats.get(id))?.follow?.pane;
		}
		/**
		* Goes on with a followed session in the chat. While a terminal still has it that is
		* refused, unless `force` says the terminal was ended for it. The agent opens the
		* session again from what was kept of it, since its program read it only when it
		* first did.
		*/
		async continueHere(instance, force = false) {
			const chat = this.of(instance);
			const follow = chat.follow;
			if (!follow) return;
			if (!force && !follow.ended && follow.pane !== void 0) fail$3(ERRORS.inUse, "A terminal still has this session.", {
				pane: follow.pane,
				kind: "terminal"
			});
			await this.goOn(chat);
		}
		/** The chat that follows a session of the agent in a terminal, if one does. */
		followerOf(agent, session) {
			for (const chat of this.chats.values()) if (chat.follow && chat.agent?.id === agent && chat.session === session) return chat.id;
		}
		/**
		* A chat that followed a session goes on with it: the agent gives it again, in the
		* program the chat has where it can. `session` is the one to go on with, where the
		* terminal went to another.
		*/
		async goOn(chat, session) {
			if (!chat.follow) return;
			const running = chat.running;
			const before = chat.session;
			const keep = running !== null && chat.phase === "ready";
			this.stopFollow(chat);
			if (session !== void 0 && session !== before && chat.cwd !== void 0) this.takeSession(chat, session, chat.cwd);
			chat.fromTerminal = true;
			if (!keep) {
				this.again(chat, false, "the session is gone on with here");
				return;
			}
			const run = chat.run;
			chat.phase = "starting";
			this.touch(chat);
			if (before !== void 0 && running.client.canClose) await running.client.closeSession(before).catch(() => {});
			if (chat.run === run) await this.openOn(chat, run, []);
		}
		/**
		* The chat a view showed went to a terminal: its other views follow the session there.
		* `except` is the view that went, which its pane takes away.
		*/
		followTerminal(id, session, pane, title, except) {
			const chat = this.chats.get(id);
			if (!chat || !chat.agent || !session || ![...chat.views].some((view) => view !== except)) return;
			this.stop(chat, "the session went to a terminal");
			this.stopFollow(chat);
			chat.follow = following(pane, title);
			chat.session = session;
			chat.kick = null;
			chat.phase = "choose";
			chat.problem = void 0;
			this.touch(chat);
			this.start(chat);
		}
		/** The chats whose agent has a session open, or is opening it, with the panes that show them. */
		async holds() {
			const live = [...this.chats.values()].filter((chat) => chat.agent && chat.session && (chat.running !== null || chat.phase === "starting"));
			if (live.length === 0) return [];
			const panes = /* @__PURE__ */ new Map();
			for (const one of await lume.views.instances(VIEWS.chat).catch(() => [])) if (typeof one.pane === "string") panes.set(one.instance, one.pane);
			return live.map((chat) => ({
				chat: chat.id,
				agent: chat.agent.id,
				session: chat.session,
				panes: [...chat.views].flatMap((view) => {
					const pane = panes.get(view);
					return pane === void 0 ? [] : [pane];
				}),
				...chat.conv.offer.title ? { title: chat.conv.offer.title } : {},
				follows: chat.follow !== null
			}));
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
		/** A chat with that agent whose program has the session open, is opening it, or follows it. */
		liveWith(agent, session) {
			if (agent === void 0 || session === void 0) return void 0;
			for (const chat of this.chats.values()) if (chat.agent?.id === agent && chat.session === session && (chat.running !== null || chat.phase === "starting")) return chat;
		}
		async terminalsOf(agent) {
			return await this.env.terminals?.(agent).catch(() => []) ?? [];
		}
		/** The terminal that runs the agent on the session, if one does. */
		async terminalWith(agent, session) {
			return (await this.terminalsOf(agent)).find((one) => one.session === session);
		}
		/** A turn that is under way is stopped for what was asked, where that was let; refused otherwise. */
		async stopTurn(chat, stop) {
			if (chat.phase !== "working") return;
			if (!stop) fail$3(ERRORS.busy, "The agent is working. Stop it first, or wait.");
			this.cancelIn(chat);
			const until = Date.now() + STOP_WAIT_MS;
			while (chat.phase === "working" && Date.now() < until) await new Promise((resolve) => lume.timers.setTimeout(() => resolve(), 100));
			if (chat.phase === "working") this.stop(chat, "its turn did not stop");
		}
		/** The chat takes another session: nothing of what it showed stays. */
		takeSession(chat, session, cwd) {
			chat.session = session;
			chat.cwd = cwd;
			chat.fromTerminal = false;
			chat.notesDue = false;
			chat.turnEndedAt = void 0;
			chat.problem = void 0;
			const kick = chat.kick;
			chat.kick = null;
			if (kick && !kick.gone) kick.done(false, "Another session was opened in the chat.");
			chat.conv = new Conversation();
			chat.conv.reset();
		}
		/**
		* Opens another of the agent's sessions in the chat, its agent giving it again. The
		* agent that runs is kept, and let go of the session it had.
		*/
		switchTo(chat, session, cwd) {
			const running = chat.running;
			const before = chat.session;
			const keep = running !== null && chat.phase === "ready";
			this.stopFollow(chat);
			this.takeSession(chat, session, cwd);
			if (!keep) {
				this.again(chat, false, "another session was opened");
				return;
			}
			const run = chat.run;
			chat.phase = "starting";
			this.touch(chat);
			(async () => {
				if (before !== void 0 && running.client.canClose) await running.client.closeSession(before).catch(() => {});
				if (chat.run === run) await this.openOn(chat, run, []);
			})();
		}
		/** Follows a session that a terminal has: it is read, and read again as it changes. */
		enterFollow(chat, session, cwd, pane, title) {
			const running = chat.running;
			const before = chat.session;
			const keep = running !== null && chat.phase === "ready";
			this.stopFollow(chat);
			this.takeSession(chat, session, cwd);
			chat.follow = following(pane, title);
			if (!keep) {
				this.again(chat, false, "a session is followed");
				return;
			}
			const run = chat.run;
			chat.phase = "starting";
			this.touch(chat);
			(async () => {
				if (before !== void 0 && running.client.canClose) await running.client.closeSession(before).catch(() => {});
				if (chat.run === run) await this.readFollowed(chat, run, true);
			})();
		}
		stopFollow(chat) {
			const follow = chat.follow;
			if (follow && follow.timer !== null) lume.timers.clearTimeout(follow.timer);
			chat.follow = null;
			chat.sink = null;
		}
		/**
		* Reads a followed session as it stands: the agent gives it whole into a copy, and the
		* conversation takes what changed from that, so that what is shown does not flicker.
		*/
		async readFollowed(chat, run, first) {
			const follow = chat.follow;
			const running = chat.running;
			const agent = chat.agent;
			const session = chat.session;
			const cwd = chat.cwd;
			if (!follow || !running || !agent || session === void 0 || cwd === void 0 || follow.reading) return;
			if (!running.client.canLoad) {
				follow.problem = `${agent.label} cannot give a session again as it goes on, so it cannot be followed here.`;
				if (first) chat.phase = "ready";
				this.touch(chat);
				return;
			}
			follow.reading = true;
			follow.due = false;
			const stamp = await this.stampOf(chat, running, session);
			if (chat.run !== run || chat.follow !== follow) return;
			if (stamp !== void 0) follow.seen = stamp;
			const sink = new Conversation();
			chat.sink = sink;
			try {
				const setup = await running.client.loadSession(session, cwd);
				if (chat.run !== run || chat.follow !== follow) return;
				const now = Date.now();
				sink.finishWriting(now);
				if (chat.conv.adopt(sink.blocks, now) && !first) follow.changedAt = now;
				const title = sink.offer.title;
				if (title) chat.conv.agentSaid(title);
				if (first) {
					chat.conv.setup(setup);
					chat.phase = "ready";
					this.env.opened?.(chat.id);
				}
				follow.problem = void 0;
			} catch (error) {
				if (chat.run !== run || chat.follow !== follow) return;
				follow.problem = `The session could not be read: ${messageOf$3(error)}`;
				if (first) chat.phase = "ready";
			} finally {
				if (chat.sink === sink) chat.sink = null;
				if (chat.run === run) follow.reading = false;
				follow.readAt = Date.now();
			}
			this.touch(chat);
			if (first) this.watch(chat, run);
		}
		/** When the agent says a session last changed, where it lists it among its newest. */
		async stampOf(chat, running, session) {
			if (!running.client.canList) return void 0;
			try {
				const row = (await running.client.listSessions(chat.cwd)).sessions.find((one) => one.sessionId === session);
				return typeof row?.updatedAt === "string" ? row.updatedAt : void 0;
			} catch {
				return;
			}
		}
		/** Looks at a followed session again in a while, and so on while it is followed. */
		watch(chat, run) {
			const follow = chat.follow;
			if (!follow) return;
			if (follow.timer !== null) lume.timers.clearTimeout(follow.timer);
			follow.timer = lume.timers.setTimeout(() => {
				follow.timer = null;
				this.look(chat, run).catch(() => {}).finally(() => {
					if (chat.follow === follow && chat.run === run && !follow.ended) this.watch(chat, run);
				});
			}, FOLLOW_MS);
		}
		/**
		* Whether a followed session changed, and how its terminal stands: it is read again
		* when it changed, and once more when no terminal has it any more.
		*/
		async look(chat, run) {
			const follow = chat.follow;
			const running = chat.running;
			const agent = chat.agent;
			const session = chat.session;
			if (!follow || !running || !agent || session === void 0 || chat.run !== run || follow.reading || chat.views.size === 0) return;
			const before = JSON.stringify(this.followMeta(follow));
			const hold = await this.terminalWith(agent.id, session);
			if (chat.follow !== follow || chat.run !== run) return;
			let due = follow.due;
			if (hold) {
				follow.pane = hold.pane;
				if (hold.title !== void 0) follow.title = hold.title;
			} else if (!follow.ended) {
				follow.ended = true;
				follow.pane = void 0;
				due = true;
			}
			const stamp = await this.stampOf(chat, running, session);
			if (chat.follow !== follow || chat.run !== run) return;
			const now = Date.now();
			if (stamp !== void 0) {
				if (stamp !== follow.seen) due = true;
			} else if (hold?.busy === true && now - follow.readAt >= READ_GAP_MS) due = true;
			if (follow.problem !== void 0 && now - follow.readAt >= READ_GAP_MS) due = true;
			follow.busy = !follow.ended && (hold?.busy === true || now - follow.changedAt < BUSY_MS);
			follow.waiting = !follow.ended && hold?.waiting === true;
			if (due && (follow.ended || now - follow.readAt >= READ_GAP_MS)) await this.readFollowed(chat, run, false);
			else if (due) follow.due = true;
			if (JSON.stringify(this.followMeta(follow)) !== before) this.touch(chat);
		}
		make(id) {
			return {
				id,
				agent: null,
				profile: null,
				cwd: void 0,
				machine: void 0,
				session: void 0,
				fromTerminal: false,
				terminalStarted: void 0,
				conv: new Conversation(),
				phase: "choose",
				problem: void 0,
				images: false,
				since: void 0,
				turnEndedAt: void 0,
				running: null,
				starting: null,
				run: 0,
				signIn: null,
				signInWith: void 0,
				notesDue: false,
				kick: null,
				views: /* @__PURE__ */ new Set(),
				answers: /* @__PURE__ */ new Map(),
				sent: "",
				flushTimer: null,
				lingerTimer: null,
				saveTimer: null,
				loaded: false,
				canList: false,
				follow: null,
				sink: null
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
			const profile = profileOf(config, state.profile ?? kept?.profile);
			const wanted = state.agent ?? kept?.agent ?? profile?.agent;
			chat.agent = agents.find((agent) => agent.id === wanted) ?? null;
			chat.profile = profile;
			const there = state.cwd !== void 0 ? state.machine : kept?.cwd !== void 0 ? kept.machine : workspace.root !== void 0 ? workspace.machine : void 0;
			chat.cwd = state.cwd ?? kept?.cwd ?? workspace.root ?? await this.env.folder();
			chat.machine = there;
			chat.session = state.session ?? kept?.session;
			chat.fromTerminal = state.fromTerminal === true;
			chat.terminalStarted = chat.fromTerminal && typeof state.terminalStarted === "number" ? state.terminalStarted : void 0;
			chat.notesDue = kept?.notesDue === true;
			if (kept && Array.isArray(kept.blocks)) chat.conv = new Conversation(kept.blocks);
			if (kept?.title) chat.conv.agentSaid(kept.title);
			if (kept?.named) chat.conv.name(kept.named);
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
			if (!chat.loaded || chat.conv.blocks.length === 0 && !chat.session && chat.conv.named === null) return;
			let blocks = chat.conv.blocks.map(settled);
			let text = "";
			for (;;) {
				const kept = {
					...chat.agent ? { agent: chat.agent.id } : {},
					...chat.profile ? { profile: chat.profile.id } : {},
					...chat.cwd ? { cwd: chat.cwd } : {},
					...chat.machine ? { machine: chat.machine } : {},
					...chat.session ? { session: chat.session } : {},
					...chat.conv.agentTitle ? { title: chat.conv.agentTitle } : {},
					...chat.conv.named !== null ? { named: chat.conv.named } : {},
					...chat.notesDue ? { notesDue: true } : {},
					blocks
				};
				text = JSON.stringify(kept);
				if (text.length <= KEPT_MAX || blocks.length <= 4) break;
				blocks = blocks.slice(Math.ceil(blocks.length / 4));
			}
			try {
				await lume.fs.write(this.file(chat.id), text);
			} catch (error) {
				lume.log.warn(`a conversation could not be kept: ${messageOf$3(error)}`);
			}
		}
		async choices(machine) {
			const config = await this.env.config();
			const workspace = await this.env.workspace();
			const agents = agentsOf(config).filter((agent) => enabled(config, workspace.key, agent.id));
			const found = await Promise.all(agents.map((agent) => this.env.found(agent, machine)));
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
			const recent = chat.agent ? (this.env.recent?.of(chat.agent.id) ?? []).filter((id) => offer.models.some((one) => one.id === id)) : [];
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
				modes: offer.modes.map((mode) => ({
					...mode,
					kind: modeKind(chat.agent?.id, mode.id, mode.name)
				})),
				...offer.mode !== void 0 ? { mode: offer.mode } : {},
				models: offer.models,
				...offer.model !== void 0 ? { model: offer.model } : {},
				...recent.length > 0 ? { recent } : {},
				efforts: offer.efforts,
				...offer.effort !== void 0 ? { effort: offer.effort } : {},
				options: offer.options,
				...chat.running && chat.signIn && !chat.problem ? { signIn: chat.signIn.shown } : {},
				commands: offer.commands,
				...offer.usage ? { usage: offer.usage } : {},
				images: chat.images,
				...chat.problem ? { problem: chat.problem } : {},
				...chat.phase === "working" && chat.since !== void 0 ? { since: chat.since } : {},
				...chat.running && chat.canList ? { canList: true } : {},
				...chat.follow ? { follow: this.followMeta(chat.follow) } : {}
			};
		}
		followMeta(follow) {
			return {
				...follow.pane !== void 0 ? { pane: follow.pane } : {},
				...follow.title !== void 0 ? { title: follow.title } : {},
				busy: follow.busy,
				...follow.waiting ? { waiting: true } : {},
				ended: follow.ended,
				...follow.problem !== void 0 ? { problem: follow.problem } : {}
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
				choices: await this.choices(chat.machine),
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
			this.env.changed?.();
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
				if (codeOf$1(error) !== "not_found") lume.log.warn(`a view was not told of a change: ${messageOf$3(error)}`);
			});
		}
		settle(chat) {
			if (chat.phase === "working") chat.turnEndedAt = Date.now();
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
			const follow = chat.follow;
			if (follow) {
				if (follow.timer !== null) lume.timers.clearTimeout(follow.timer);
				follow.timer = null;
				follow.reading = false;
			}
			chat.sink = null;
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
			const kick = chat.kick;
			chat.kick = null;
			if (kick && !kick.gone) kick.done(false, message);
			this.touch(chat);
		}
		/** Says what the conversation was opened to say, now that its agent is ready. */
		deliverKick(chat) {
			const kick = chat.kick;
			if (!kick || chat.phase !== "ready") return;
			chat.kick = null;
			if (kick.gone) return;
			try {
				this.sendIn(chat, { text: kick.text });
				kick.done(true);
			} catch (error) {
				kick.done(false, messageOf$3(error));
			}
		}
		/** The same agent again, from nothing or going on with what there was. */
		again(chat, fresh, why) {
			this.stop(chat, why);
			if (fresh) {
				this.stopFollow(chat);
				chat.session = void 0;
				chat.notesDue = false;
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
		async start(chat, asked = false) {
			const agent = chat.agent;
			if (!agent) return;
			chat.phase = "starting";
			chat.problem = void 0;
			this.touch(chat);
			const launch = chatLaunch(agent, chat.profile);
			const command = launch.command;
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
				link = await openLink({
					...agent,
					acp: command
				}, cwd, launch.env, chat.machine, {
					update: (session, update) => {
						if (chat.run !== run || chat.session !== void 0 && session !== chat.session) return;
						if (chat.sink) {
							chat.sink.apply(update, Date.now());
							return;
						}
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
				const machine = chat.machine;
				if (kind === "machine" && machine !== void 0 && !asked && this.env.allowOn) {
					if (await this.env.allowOn(machine).catch(() => false)) {
						if (chat.run === run) this.start(chat, true);
						return;
					}
				}
				if (kind === "machine") this.broken(chat, ERRORS.notAllowed, `${agent.label} was not allowed to run in ${machine === void 0 ? "that distribution" : machineName(machine)}.`, "Allow it in the plugin's settings view, then start it again.");
				else if (kind === "denied") this.broken(chat, ERRORS.notAllowed, `Lume has not been allowed to run \`${command.program}\` for this plugin.`, "Allow it in the plugin's settings view, under the agent.");
				else if (kind === "not_found") this.broken(chat, ERRORS.notInstalled, `\`${command.program}\` was not found ${chat.machine === void 0 ? "on this machine" : `in ${machineName(chat.machine)}`}.`, agent.install ? `Install it with: ${agent.install}` : `Install ${agent.label}, or change its command in the settings.`);
				else if (kind === "greeting") {
					const said = error instanceof LinkFailure ? error.stderrTail : "";
					this.broken(chat, ERRORS.protocol, `${agent.label} did not start a conversation: ${messageOf$3(error)}`, said !== "" ? said : void 0);
				} else this.broken(chat, ERRORS.protocol, `${agent.label} could not be started: ${messageOf$3(error)}`);
				return;
			}
			if (chat.run !== run) {
				link.stop("it was started again");
				return;
			}
			chat.starting = null;
			chat.running = link;
			chat.images = link.client.takesImages;
			chat.canList = link.client.canList;
			await this.openOn(chat, run, launch.skipped, signInWith);
		}
		/**
		* Opens the conversation's session on its agent, which runs: the one it had, where the
		* agent can go on with it, or a new one. One that follows a terminal's session reads it.
		*/
		async openOn(chat, run, skipped, signInWith) {
			const link = chat.running;
			const agent = chat.agent;
			const cwd = chat.cwd;
			if (!link || !agent || cwd === void 0 || chat.run !== run) return;
			if (chat.follow) {
				await this.readFollowed(chat, run, true);
				return;
			}
			const client = link.client;
			const command = chatLaunch(agent, chat.profile).command;
			try {
				const opened = await openSession(client, {
					cwd,
					...chat.session !== void 0 ? { session: chat.session } : {},
					fromTerminal: chat.fromTerminal,
					...chat.fromTerminal && chat.terminalStarted !== void 0 ? { terminalStarted: chat.terminalStarted } : {},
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
				const ways = shownMethods(link.program, command?.args ?? [], client.authMethods);
				chat.signIn = ways.length > 0 ? {
					program: link.program,
					methods: client.authMethods,
					shown: ways
				} : null;
				chat.fromTerminal = false;
				chat.conv.setup(opened.setup);
				if (link.init.agentInfo?.title && !chat.conv.offer.title) chat.conv.offerChanged = true;
				if (opened.note) chat.conv.note(opened.note, "info", Date.now());
				if (opened.how === "new") chat.notesDue = Boolean(chat.profile?.notes);
				chat.phase = "ready";
				this.touch(chat);
				this.env.opened?.(chat.id);
				await this.applyProfile(chat, skipped, opened.how === "new");
				if (chat.run !== run) return;
				this.tellOffer(chat);
				this.deliverKick(chat);
			} catch (error) {
				if (chat.run !== run) return;
				const said = link.stderr();
				this.stop(chat, "it could not be started");
				this.broken(chat, ERRORS.protocol, `${agent.label} did not start a conversation: ${messageOf$3(error)}`, said !== "" ? said : void 0);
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
		/**
		* What a profile names is set on the agent, each thing where the agent offers it.
		* What it does not take is said in the conversation, once, when the session begins.
		*/
		async applyProfile(chat, before, say) {
			const profile = chat.profile;
			const agent = chat.agent;
			const running = chat.running;
			if (!profile || !agent || !running || !chat.session) return;
			const run = chat.run;
			const skipped = await applyProfile({
				agent,
				profile,
				client: running.client,
				session: chat.session,
				conv: chat.conv,
				before,
				live: () => chat.run === run
			});
			if (skipped === null || chat.run !== run) return;
			this.touch(chat);
			if (!say) return;
			const note = skippedNote(profile, skipped);
			if (note !== void 0) {
				chat.conv.note(note, "warn", Date.now());
				this.touch(chat);
			}
		}
		/** What the running agent offers is kept, for choosing a profile's settings from. */
		tellOffer(chat) {
			if (!chat.agent || !chat.running) return;
			const offer = chat.conv.offer;
			this.env.offered(chat.agent.id, chat.profile?.provider ?? "", {
				models: offer.models.map((one) => ({
					id: one.id,
					name: one.name
				})),
				modes: offer.modes.map((one) => one.id),
				efforts: offer.efforts.map((one) => one.id)
			});
		}
		ended(chat, run, code, said) {
			if (chat.run !== run) return;
			const working = chat.phase === "working";
			this.stop(chat, "the agent's program ended");
			if (working) chat.conv.note("The agent's program ended in the middle of its answer.", "error", Date.now());
			this.broken(chat, ERRORS.protocol, `${chat.agent?.label ?? "The agent"}'s program ended${code === null ? "" : ` with code ${code}`}.`, said !== "" ? said : void 0);
		}
	};
	// src/host/claude-registry.ts
	/** A process's file, as the plugin reads it. */
	function recordPath(pid) {
		return `\${home}/.claude/sessions/${pid}.json`;
	}
	/** What a file says, or nothing where it is not such a file or names another process. */
	function parseRecord(text, pid) {
		let value;
		try {
			value = JSON.parse(text);
		} catch {
			return null;
		}
		if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
		const record = value;
		const session = record["sessionId"];
		if (record["pid"] !== pid || typeof session !== "string" || !/^[A-Za-z0-9._:-]{1,128}$/.test(session)) return null;
		return {
			pid,
			sessionId: session,
			...typeof record["cwd"] === "string" ? { cwd: record["cwd"] } : {},
			...typeof record["kind"] === "string" ? { kind: record["kind"] } : {}
		};
	}
	/** The session the program of Claude Code with that process number is on, if it says. */
	async function sessionOfProcess(pid) {
		if (!Number.isInteger(pid) || pid <= 0) return void 0;
		try {
			return parseRecord(await lume.fs.read(recordPath(pid)), pid)?.sessionId;
		} catch {
			return;
		}
	}
	// src/host/marks.ts
	/**
	* The marks of the agents, as drawings: the ones kept in `icons/brands`, drawn from
	* Devicons, and Pi's own from its press kit. The settings page draws them, and other
	* plugins are given them with what a new session can be, to draw beside an agent's
	* name. A drawing's `currentColor` is the text's; an agent with none has no mark.
	*/
	/** Each built-in agent's mark, by its id. */
	var AGENT_MARKS = {
		claude: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><path fill=\"#D97757\" fill-rule=\"evenodd\" d=\"M525 273.7h75v77.6h-75V427h-37.2v73H450v-73h-37.2v73H375v-73H225v73h-37.8v-73H150v73h-37.8v-73H75v-75.7H0v-77.6h75V125h450zm-375 0h37.2v-71.1H150zm262.8 0H450v-71.1h-37.2z\" clip-rule=\"evenodd\"></path></svg>\r\n",
		codex: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><g transform=\"translate(-100 -100)scale(33.33333)\"><path fill=\"url(#devicon-codex-icon-2-a)\" d=\"M9.064 3.344a4.6 4.6 0 0 1 2.285-.312q1.5.173 2.673 1.275.016.015.037.021a.1.1 0 0 0 .043 0 4.55 4.55 0 0 1 3.046.275l.047.022.116.057a4.58 4.58 0 0 1 2.188 2.399q.313.765.315 1.595a4.2 4.2 0 0 1-.134 1.223.12.12 0 0 0 .03.115q.89.91 1.183 2.17.433 2.138-.887 3.854l-.136.166a4.55 4.55 0 0 1-2.201 1.388.12.12 0 0 0-.081.076c-.191.551-.383 1.023-.74 1.494-.9 1.187-2.222 1.846-3.711 1.838q-1.78-.009-3.157-1.302a.11.11 0 0 0-.105-.024c-.388.125-.78.143-1.204.138a4.44 4.44 0 0 1-1.945-.466 4.54 4.54 0 0 1-1.61-1.335c-.152-.202-.303-.392-.414-.617a6 6 0 0 1-.37-.961 4.6 4.6 0 0 1-.014-2.298.1.1 0 0 0 .006-.056.1.1 0 0 0-.027-.048 4.5 4.5 0 0 1-1.034-1.651 3.9 3.9 0 0 1-.251-1.192 5.2 5.2 0 0 1 .141-1.6Q3.659 7.92 5.086 6.97q.318-.212.601-.33a6 6 0 0 1 .646-.227.1.1 0 0 0 .065-.066 4.5 4.5 0 0 1 .829-1.615 4.54 4.54 0 0 1 1.837-1.388m3.482 10.565a.637.637 0 0 0 0 1.272h3.636a.637.637 0 1 0 0-1.272zM8.462 9.23a.637.637 0 0 0-1.106.631l1.272 2.224-1.266 2.136a.636.636 0 1 0 1.095.649l1.454-2.455a.64.64 0 0 0 .005-.64z\"></path><defs><linearGradient id=\"devicon-codex-icon-2-a\" x1=\"12\" x2=\"12\" y1=\"3\" y2=\"21\" gradientUnits=\"userSpaceOnUse\"><stop stop-color=\"#B1A7FF\"></stop><stop offset=\".5\" stop-color=\"#7A9DFF\"></stop><stop offset=\"1\" stop-color=\"#3941FF\"></stop></linearGradient></defs></g></svg>\r\n",
		gemini: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><g clip-path=\"url(#devicon-google-gemini-icon-4-a)\"><path fill=\"#3186FF\" d=\"M535 268.2A385 385 0 0 1 313.3 10.4a13.7 13.7 0 0 0-26.6 0 385 385 0 0 1-100.3 176 387 387 0 0 1-176 100.3 13.7 13.7 0 0 0 0 26.6 387 387 0 0 1 176 100.3 385 385 0 0 1 100.3 176 13.7 13.7 0 0 0 26.6 0 386 386 0 0 1 100.3-176 385 385 0 0 1 176-100.3 13.7 13.7 0 0 0 0-26.6q-28-7-54.6-18.5\"></path><path fill=\"url(#devicon-google-gemini-icon-5-b)\" d=\"M535 268.2A385 385 0 0 1 313.3 10.4a13.7 13.7 0 0 0-26.6 0 385 385 0 0 1-100.3 176 387 387 0 0 1-176 100.3 13.7 13.7 0 0 0 0 26.6 387 387 0 0 1 176 100.3 385 385 0 0 1 100.3 176 13.7 13.7 0 0 0 26.6 0 386 386 0 0 1 100.3-176 385 385 0 0 1 176-100.3 13.7 13.7 0 0 0 0-26.6q-28-7-54.6-18.5\"></path><path fill=\"url(#devicon-google-gemini-icon-6-c)\" d=\"M535 268.2A385 385 0 0 1 313.3 10.4a13.7 13.7 0 0 0-26.6 0 385 385 0 0 1-100.3 176 387 387 0 0 1-176 100.3 13.7 13.7 0 0 0 0 26.6 387 387 0 0 1 176 100.3 385 385 0 0 1 100.3 176 13.7 13.7 0 0 0 26.6 0 386 386 0 0 1 100.3-176 385 385 0 0 1 176-100.3 13.7 13.7 0 0 0 0-26.6q-28-7-54.6-18.5\"></path><path fill=\"url(#devicon-google-gemini-icon-7-d)\" d=\"M535 268.2A385 385 0 0 1 313.3 10.4a13.7 13.7 0 0 0-26.6 0 385 385 0 0 1-100.3 176 387 387 0 0 1-176 100.3 13.7 13.7 0 0 0 0 26.6 387 387 0 0 1 176 100.3 385 385 0 0 1 100.3 176 13.7 13.7 0 0 0 26.6 0 386 386 0 0 1 100.3-176 385 385 0 0 1 176-100.3 13.7 13.7 0 0 0 0-26.6q-28-7-54.6-18.5\"></path></g><defs><linearGradient id=\"devicon-google-gemini-icon-5-b\" x1=\"163.7\" x2=\"272.8\" y1=\"395.4\" y2=\"299.9\" gradientUnits=\"userSpaceOnUse\"><stop stop-color=\"#08B962\"></stop><stop offset=\"1\" stop-color=\"#08B962\" stop-opacity=\"0\"></stop></linearGradient><linearGradient id=\"devicon-google-gemini-icon-6-c\" x1=\"190.9\" x2=\"286.4\" y1=\"122.7\" y2=\"272.7\" gradientUnits=\"userSpaceOnUse\"><stop stop-color=\"#F94543\"></stop><stop offset=\"1\" stop-color=\"#F94543\" stop-opacity=\"0\"></stop></linearGradient><linearGradient id=\"devicon-google-gemini-icon-7-d\" x1=\"68.2\" x2=\"450\" y1=\"340.9\" y2=\"299.9\" gradientUnits=\"userSpaceOnUse\"><stop stop-color=\"#FABC12\"></stop><stop offset=\".5\" stop-color=\"#FABC12\" stop-opacity=\"0\"></stop></linearGradient><clipPath id=\"devicon-google-gemini-icon-4-a\"><path fill=\"#fff\" d=\"M0 0h600v600H0z\"></path></clipPath></defs></svg>\r\n",
		copilot: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><path fill=\"currentColor\" d=\"M481.1 129.8c33 34.8 47 82.4 52.8 149.2 15.5 0 30 3.4 39.8 16.8l18.2 24.7A41 41 0 0 1 600 345v67.2a28 28 0 0 1-11.3 22.3C506 495.1 403.9 543.8 300 543.8c-115 0-230.1-66.3-288.7-109.3A28 28 0 0 1 0 412.2V345c0-8.9 2.8-17.4 8-24.5l18.3-24.7C36 282.5 50.6 279 66 279c6-66.7 19.8-114.4 53-149.2 62.3-66.1 145-73.4 180-73.5h1.1c34.5 0 118.1 6.7 181.1 73.5m-181 111q-11 0-24.1 1.3a64 64 0 0 1-14.3 28.4 105 105 0 0 1-74.8 30.3c-16 0-32.7-3.3-46.3-12-13 4.3-25.3 10.4-26.1 25.6-1.4 28.8-1.5 57.6-1.6 86.3q0 21.8-.4 43.4a22 22 0 0 0 12.8 19.6c62 28.3 120.7 42.6 174.7 42.6s112.6-14.3 174.7-42.6a22 22 0 0 0 12.7-19.6q1.2-64.9-1.9-129.7c-.8-15.3-13.2-21.3-26.1-25.5a87 87 0 0 1-46.3 11.9c-17 0-48.5-4-74.8-30.3A64 64 0 0 1 324 242q-12-1.2-24-1.3m-63.2 103a24.3 24.3 0 0 1 24.4 24.3v45a24.4 24.4 0 0 1-48.8 0v-45c0-13.4 11-24.4 24.4-24.4m125 0a24.3 24.3 0 0 1 24.4 24.3v45a24.4 24.4 0 0 1-48.8 0v-45c0-13.4 11-24.4 24.4-24.4m-171-221.2c-26.3 2.7-48.4 11.3-59.6 23.3-24.4 26.6-19.2 94.1-5.3 108.4 10.1 10 29.3 16.8 49.9 16.8a98 98 0 0 0 70.5-28.5c10.8-10.5 17.6-36.7 16.8-63.3-.7-21.4-6.7-39-15.7-46.6-9.7-8.6-31.9-12.3-56.6-10m161.6 10.2c-9 7.4-15 25-15.7 46.4-.8 26.7 6 53 16.8 63.4a98 98 0 0 0 70.5 28.5c20.6 0 39.8-6.7 49.9-16.9 13.9-14.2 19.1-81.7-5.2-108.3-11.3-12-33.4-20.7-59.7-23.3-24.7-2.2-46.9 1.5-56.6 10.2M300 187.5q-9 0-21 1.1 1 6.3 1.5 13.5.1 5-.4 10.5 11-.9 19.9-.7 8.8-.2 19.9.7-.5-5.5-.4-10.5.5-7.2 1.5-13.5-12-1-21-1.1\"></path></svg>\r\n",
		cursor: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><mask id=\"devicon-cursor-icon-1-a\" width=\"525\" height=\"600\" x=\"37\" y=\"0\" maskUnits=\"userSpaceOnUse\" style=\"mask-type:luminance\"><path fill=\"#fff\" d=\"M37 0h525v600H37z\"></path></mask><g mask=\"url(#devicon-cursor-icon-1-a)\"><path fill=\"#72716d\" d=\"m299.5 300 260 150.1a19 19 0 0 1-6.8 6.8l-243 140.4a20 20 0 0 1-20.4 0l-243-140.4a19 19 0 0 1-6.8-6.8z\"></path><path fill=\"#55544f\" d=\"M299.5 0v300l-260 150.1A19 19 0 0 1 37 441V159a19 19 0 0 1 9.3-16l243-140.4A20 20 0 0 1 299.5 0\"></path><path fill=\"#43413c\" d=\"M559.5 149.9a19 19 0 0 0-6.8-6.8L309.7 2.7A20 20 0 0 0 299.5 0v300l260 150.1a19 19 0 0 0 2.5-9.2V159q0-5-2.5-9.2z\"></path><path fill=\"#d6d5d2\" d=\"M541.3 160.4a9 9 0 0 1 0 8.7l-236 408.8c-1.6 2.8-5.8 1.7-5.8-1.5V307a12 12 0 0 0-1.6-6z\"></path><path fill=\"#fff\" d=\"M541.3 160.4 298 300.9a12 12 0 0 0-4.4-4.4L60.2 161.8c-2.8-1.6-1.6-5.8 1.5-5.8h472c3.4 0 6.2 1.8 7.6 4.4\"></path></g></svg>\r\n",
		qwen: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><path fill=\"#082DFF\" d=\"M497.8 70.6H350q0-9.6-5-18.2L325.4 18a37 37 0 0 0-31.6-18h-39.6c-13 0-25 6.9-31.5 18.2L162 123a36 36 0 0 0 0 36.3l19.8 34.3a37 37 0 0 0 31.5 18.2h284.3c13 0 25-7 31.5-18.2l19.8-34.3a36 36 0 0 0 0-36.3l-19.8-34.3a37 37 0 0 0-31.5-18.2M9.4 247.7l73.9 128Q75 380.5 70 389l-19.8 34.3a36 36 0 0 0 0 36.3L70 493.8a37 37 0 0 0 31.5 18.3h121c13 0 25-7 31.6-18.3l19.8-34.2a36 36 0 0 0 0-36.3L131.9 177a37 37 0 0 0-31.6-18.2H60.7c-13 0-25 6.9-31.5 18.2L9.4 211.4a36 36 0 0 0 0 36.3M407 582.2l73.8-128q8.3 4.8 18.2 4.9h39.6c13 0 25-6.9 31.5-18.2l19.8-34.3a36 36 0 0 0 0-36.3l-60.5-104.9a37 37 0 0 0-31.5-18.2h-39.6c-13 0-25 7-31.5 18.2L284.7 511.6a36 36 0 0 0 0 36.3l19.8 34.3a37 37 0 0 0 31.5 18.2h39.6c13 0 25-7 31.5-18.2z\"></path></svg>\r\n",
		goose: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><path fill=\"currentColor\" d=\"m598 562.6-50.2-41.3a309 309 0 0 1-68.6-79.6 309 309 0 0 0-101-103L358 326.8a28 28 0 0 1-12.4-20.8q-.7-8.1 3.9-14.6c10.5-14.8 67.7-76.4 77.7-84.7 12.8-10.6 27.1-19.4 40.4-29.5l5.6-4.3.2-.2q6.6-4.9 11.5-11.1c15.5-18 15.2-33.2 15.2-33.2a44 44 0 0 0-19.7-22.6 44 44 0 0 1 28.3 9.1A803 803 0 0 0 526 86.8c1.6-2.7 2.4-7.7-.6-10.4l-.2-.2-.1-.2-.5-.4-.2-.2-.2-.2-.4-.4-.2-.2-.2-.2c-2.7-3-7.7-2.2-10.4-.6-14.6 8.6-28.8 17.8-41.7 26 0 0-15.2-.4-33.2 15.2a63 63 0 0 0-11.1 11.5l-.2.2-4.3 5.6c-10.1 13.3-19 27.6-29.5 40.4-8.3 10-69.9 67.2-84.7 77.7q-6.4 4.6-14.6 4c-8.5-.8-16-5.6-20.8-12.5l-11.7-20.2a309 309 0 0 0-103-101A309 309 0 0 1 78.5 52L37.3 2c-2-2.5-6-2-7.4.8A277 277 0 0 0 9.4 57a2 2 0 0 0 .4 1.7c8.5 10.4 28.3 33 51.8 52.3 1.6 1.3.3 4-1.7 3.4A289 289 0 0 1 5 92.4 2 2 0 0 0 2.2 94a253 253 0 0 0-.5 60 2 2 0 0 0 1.2 1.5c16.8 7.3 43.8 18 72 24.7 2.1.5 2 3.5 0 3.9-22 4.1-45.1 5-63.9 4.8a2 2 0 0 0-1.9 2.5q5.6 20 15.6 40.4 4.2 9.2 9 18a3 3 0 0 0 2.8 1.6c15.5-.8 34.2-2.4 53-5.7 3.2-.6 5 3.6 2.2 5.4a316 316 0 0 1-39 22 3 3 0 0 0-1.2 4.5 254 254 0 0 0 24.8 28.8s44.3 45.6 45.5 49.2c25.8-26.5 68.3-55.8 115.2-81.4-62.8 51-97.8 88.8-115.4 110.2l-12.3 17.3Q99.6 415 92.7 430c-15.5 33.3-41 100.7-41 100.7a13 13 0 0 0 3 14q.2 0 .3.2l.2.2a13 13 0 0 0 13.9 3s67.4-25.5 100.7-41q15-7 28.5-16.5l19-13.6c10-7.1 23.8-6 32.5 2.7l43.7 43.8q13.6 13.5 28.9 24.8a3 3 0 0 0 4.5-1.1c6-12.7 13.4-26.3 22-39 1.7-2.8 6-1 5.4 2.1-3.3 18.8-5 37.5-5.7 53a3 3 0 0 0 1.5 2.8q8.8 4.9 18 9a236 236 0 0 0 40.4 15.6 2 2 0 0 0 2.5-1.9c-.2-18.8.7-41.8 4.8-63.8.4-2.1 3.4-2.2 3.9-.1a450 450 0 0 0 24.7 72q.5 1 1.6 1.2c21.3 2.4 41.5 1.8 60-.5a2 2 0 0 0 1.4-2.8 295 295 0 0 1-22-54.8c-.5-2 2.1-3.4 3.4-1.8 19.3 23.6 42 43.4 52.3 51.9a2 2 0 0 0 1.8.4c26-6.9 45.2-15.9 54.4-20.6a4.4 4.4 0 0 0 .7-7.3\"></path></svg>\r\n",
		opencode: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><g fill-rule=\"evenodd\"><path fill=\"#CFCECD\" d=\"M420 480H180V240h240z\"></path><path fill=\"#211E1E\" d=\"M420 120H180v360h240zm120 480H60V0h480z\"></path></g></svg>\r\n",
		antigravity: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" fill=\"currentColor\" viewBox=\"0 0 600 600\"><mask id=\"devicon-google-antigravity-icon-12-a\" width=\"618\" height=\"579.4\" x=\"0\" y=\"23.6\" maskUnits=\"userSpaceOnUse\"><path fill=\"#fff\" d=\"M543.8 563.8c33.5 25.1 83.7 8.4 37.7-37.7-138.2-134-108.9-502.5-280.6-502.5S158.5 392.1 20.4 526.1C-30 576.4 24.6 589 58 563.8c129.8-88 121.4-242.9 242.8-242.9s113 155 242.9 242.9\"></path></mask><g mask=\"url(#devicon-google-antigravity-icon-12-a)\"><g filter=\"url(#devicon-google-antigravity-icon-13-b)\"><path fill=\"#FFE432\" d=\"M-25.5-101.2C-35.6-11.4 41.7 71.1 147.3 83.1S346.8 32 357-57.7 289.8-230 184.2-242-15.3-191-25.5-101.2\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-14-c)\"><path fill=\"#FC413D\" d=\"M381.7 192.3c26.5 114 142.3 184.4 258.7 157.3 116.5-27 189.4-141.3 163-255.2C776.8-19.6 661-90 544.5-63S355.3 78.4 381.7 192.3\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-15-d)\"><path fill=\"#00B95C\" d=\"M-311 268.7c33.4 117.6 184 177.8 336.3 134.5s248.6-173.7 215.2-291.3S56.5-66-95.8-22.6s-248.7 173.8-215.3 291.3\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-16-e)\"><path fill=\"#00B95C\" d=\"M-311 268.7c33.4 117.6 184 177.8 336.3 134.5s248.6-173.7 215.2-291.3S56.5-66-95.8-22.6s-248.7 173.8-215.3 291.3\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-17-f)\"><path fill=\"#00B95C\" d=\"M-190.2 366.2c83.8 85.6 228.2 80.2 322.4-12.1 94.3-92.3 102.7-236.5 18.9-322C67.3-53.7-77.1-48.3-171.3 44c-94.3 92.3-102.7 236.5-18.9 322\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-18-g)\"><path fill=\"#3186FF\" d=\"M248.3 689c26 112.1 134.6 182.6 242.5 157.6 108-25.1 174.3-136.3 148.3-248.3S504.5 415.7 396.6 440.8 222.3 577 248.3 689\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-19-h)\"><path fill=\"#FBBC04\" d=\"M64.3-206C9.8-84.6 69.4 60.4 197.5 117.9S473.5 123.5 528 2s-5-266.3-133.2-323.7-276-5.7-330.5 115.7\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-20-i)\"><path fill=\"#3186FF\" d=\"M-81.7 965.8C-213.6 914 12 487.8 68 345s208.4-216.6 340.3-164.8 288.4 337 232.3 479.9S50.3 1017.6-81.7 965.8\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-21-j)\"><path fill=\"#749BFF\" d=\"M717.7 435.4c-35.3 41.2-127.5 20.2-205.8-47-78.4-67.1-113.3-155-78-196.2s127.5-20.2 205.9 47c78.4 67.1 113.3 155 78 196.2\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-22-k)\"><path fill=\"#FC413D\" d=\"M454 225.5c145.3 98.3 312.6 104.8 373.7 14.5S820.6-3.2 675.3-101.5s-312.6-104.7-373.7-14.4 7.2 243.2 152.5 341.4\"></path></g><g filter=\"url(#devicon-google-antigravity-icon-23-l)\"><path fill=\"#FFEE48\" d=\"M-22.9 65.7c-36 86.8-24.2 174.2 26.3 195.1S124 228.3 160 141.5s24.2-174.2-26.3-195.1S13.1-21.1-22.9 65.7\"></path></g></g><defs><filter id=\"devicon-google-antigravity-icon-13-b\" width=\"495.9\" height=\"439.7\" x=\"-82.2\" y=\"-299.3\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"27.9\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-14-c\" width=\"972.5\" height=\"964.1\" x=\"106.3\" y=\"-338.7\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"135\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-15-d\" width=\"1023.9\" height=\"912.9\" x=\"-547.2\" y=\"-266.1\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"114.8\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-16-e\" width=\"1023.9\" height=\"912.9\" x=\"-547.2\" y=\"-266.1\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"114.8\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-17-f\" width=\"915.8\" height=\"914.9\" x=\"-477.5\" y=\"-258.3\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"114.8\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-18-g\" width=\"838.3\" height=\"852.2\" x=\"24.5\" y=\"217.6\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"109.1\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-19-h\" width=\"899.5\" height=\"881.9\" x=\"-153.6\" y=\"-542.9\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"98.8\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-20-i\" width=\"1127.8\" height=\"1163.1\" x=\"-299\" y=\"-12.9\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"88.3\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-21-j\" width=\"627.4\" height=\"601.4\" x=\"262.1\" y=\"13.1\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"79\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-22-k\" width=\"837.7\" height=\"750.2\" x=\"145.8\" y=\"-313.1\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"66.7\"></feGaussianBlur></filter><filter id=\"devicon-google-antigravity-icon-23-l\" width=\"554.8\" height=\"653.8\" x=\"-208.9\" y=\"-223.3\" color-interpolation-filters=\"sRGB\" filterUnits=\"userSpaceOnUse\"><feFlood flood-opacity=\"0\" result=\"BackgroundImageFix\"></feFlood><feBlend in=\"SourceGraphic\" in2=\"BackgroundImageFix\" result=\"shape\"></feBlend><feGaussianBlur result=\"effect1_foregroundBlur_111_52\" stdDeviation=\"82.6\"></feGaussianBlur></filter></defs></svg>\r\n",
		pi: "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"150 150 500 500\"><path fill=\"#F09082\" d=\"M165.29 165.29H517.36V400H400V282.65H165.29Z\"/><path fill=\"#4D9ABF\" d=\"M165.29 282.65H282.65V400H400V517.36H282.65V634.72H165.29Z\"/><path fill=\"#F1BE58\" d=\"M517.36 400H634.72V634.72H517.36Z\"/></svg>\r\n"
	};
	/** An agent's mark, by its id; none for an agent the user added. */
	function markOf(id) {
		return Object.hasOwn(AGENT_MARKS, id) ? AGENT_MARKS[id] : void 0;
	}
	// src/host/cli.ts
	var RUN_USAGE = "usage: lume agent run [--profile <name>] [--cwd <folder>] [--allow-edits] \"prompt\"";
	/**
	* Reads what was typed after `lume agent run`. The words that are no option are the
	* prompt, joined; what was piped in comes after them, or is the prompt by itself.
	*/
	function parseRun(argv, stdin) {
		const words = [];
		let profile;
		let cwd;
		let allow = "deny";
		let plain = false;
		for (let at = 0; at < argv.length; at += 1) {
			const word = argv[at];
			if (plain || !word.startsWith("-") || word === "-") {
				words.push(word);
				continue;
			}
			if (word === "--") {
				plain = true;
				continue;
			}
			if (word === "--help" || word === "-h") return {
				ok: false,
				help: true,
				why: ""
			};
			if (word === "--allow-edits") {
				allow = "profile";
				continue;
			}
			const [name, given] = word.includes("=") ? [word.slice(0, word.indexOf("=")), word.slice(word.indexOf("=") + 1)] : [word, void 0];
			if (name !== "--profile" && name !== "-p" && name !== "--cwd") return {
				ok: false,
				help: false,
				why: `${name} is not an option of this command.`
			};
			let value = given;
			if (value === void 0) {
				at += 1;
				value = argv[at];
			}
			if (value === void 0 || value === "") return {
				ok: false,
				help: false,
				why: `${name} needs a value.`
			};
			if (name === "--cwd") cwd = value;
			else profile = value;
		}
		const typed = words.join(" ").trim();
		const piped = (stdin ?? "").trim() === "" ? "" : stdin;
		const prompt = typed !== "" && piped !== "" ? `${typed}\n\n${piped}` : typed !== "" ? typed : piped;
		if (prompt.trim() === "") return {
			ok: false,
			help: false,
			why: "There is no prompt."
		};
		return {
			ok: true,
			...profile !== void 0 ? { profile } : {},
			...cwd !== void 0 ? { cwd } : {},
			allow,
			prompt
		};
	}
	/** A folder that was typed, from the folder it was typed in. */
	function folderFrom(base, typed) {
		if (typed === void 0) return base;
		if (/^([A-Za-z]:[\\/]|[\\/])/.test(typed) || base === "") return typed;
		const sep = base.includes("\\") && !base.includes("/") ? "\\" : "/";
		return `${base.replace(/[\\/]+$/, "")}${sep}${typed}`;
	}
	/**
	* A folder as a path. A shell may say where it is as an address, `file://host/C:/src`,
	* and a program is not started in an address.
	*/
	function folderOf(cwd) {
		const address = /^file:\/\/[^/]*(\/.*)$/i.exec(cwd);
		if (!address) return cwd;
		let path = address[1];
		try {
			path = decodeURIComponent(path);
		} catch {}
		const drive = /^\/([A-Za-z]:)(\/.*)?$/.exec(path);
		return drive ? `${drive[1]}${(drive[2] ?? "/").replace(/\//g, "\\")}` : path;
	}
	function messageOf$2(error) {
		return error instanceof Error ? error.message : String(error);
	}
	function record$1(value) {
		return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
	}
	/** Why an answer that ended is not whole, where it is not. */
	var CUT = {
		max_tokens: "the answer was cut off: it reached the model's limit",
		max_turn_requests: "the agent stopped after as many steps as it takes in one turn",
		refusal: "the agent declined to go on with this",
		output_limit: "the answer was cut off: it was longer than a run collects"
	};
	/** One call of `lume agent run`'s command. */
	async function runVerb(runs, args) {
		const asked = record$1(args);
		const next = asked["next"];
		if (next === void 0 || next === null) {
			const parsed = parseRun(Array.isArray(asked["argv"]) ? asked["argv"].filter((word) => typeof word === "string") : [], typeof asked["stdin"] === "string" ? asked["stdin"] : void 0);
			if (!parsed.ok) {
				if (parsed.help) return {
					out: `${RUN_USAGE}\n`,
					code: 0
				};
				return {
					err: `lume agent run: ${parsed.why}\n${RUN_USAGE}\n`,
					code: 2
				};
			}
			try {
				return { next: {
					ticket: (await runs.start({
						...parsed.profile !== void 0 ? { profile: parsed.profile } : {},
						cwd: folderFrom(typeof asked["cwd"] === "string" ? asked["cwd"] : "", parsed.cwd),
						allow: parsed.allow,
						prompt: parsed.prompt
					})).ticket,
					at: 0,
					line: true
				} };
			} catch (error) {
				return {
					err: `lume agent run: ${messageOf$2(error)}\n`,
					code: 1
				};
			}
		}
		const held = record$1(next);
		const ticket = typeof held["ticket"] === "string" ? held["ticket"] : "";
		const from = typeof held["at"] === "number" ? held["at"] : 0;
		let step;
		try {
			step = await runs.step(ticket, from, asked["cancel"] === true);
		} catch (error) {
			return {
				err: `lume agent run: ${messageOf$2(error)}\n`,
				code: 1
			};
		}
		const line = step.text === "" ? held["line"] !== false : step.text.endsWith("\n");
		const out = step.text;
		if (step.state === "running") return {
			...out !== "" ? { out } : {},
			next: {
				ticket,
				at: step.at,
				line
			}
		};
		const ended = `${out}${line ? "" : "\n"}`;
		const printed = ended !== "" ? { out: ended } : {};
		if (step.state === "cancelled") return {
			...printed,
			code: 130
		};
		if (step.state === "failed") return {
			...printed,
			err: `lume agent run: ${step.message ?? "the run failed"}\n`,
			code: 1
		};
		const cut = step.stop !== void 0 ? CUT[step.stop] : void 0;
		return {
			...printed,
			...cut !== void 0 ? { err: `lume agent run: ${cut}\n` } : {},
			code: 0
		};
	}
	var STATE_WORDS = {
		ready: "ready",
		limited: "terminal-only",
		missing: "missing",
		unknown: "unknown",
		off: "off"
	};
	/** The lines of `lume agent list`: one for each profile, then one for each agent. */
	function listLines(rows) {
		const cells = rows.map((row) => [
			row.kind,
			row.id,
			row.agent ?? "-",
			STATE_WORDS[row.state],
			row.name
		]);
		const widths = [
			0,
			1,
			2,
			3
		].map((column) => Math.max(0, ...cells.map((row) => row[column].length)));
		return cells.map((row) => row.map((cell, column) => column < 4 ? cell.padEnd(widths[column]) : cell).join("  ").trimEnd()).map((line) => `${line}\n`).join("");
	}
	// src/host/runs.ts
	/**
	* Runs without a pane: a profile's agent is started, given one message, and what it
	* answers is collected as text until it is done. Whoever started a run asks for the text
	* a piece at a time by the run's ticket, and may cancel it.
	*
	* A run answers the agent's questions itself, by a rule set when it starts: it says no,
	* unless it was told that the profile decides and the profile lets edits through. An
	* agent that does not ask can still act; a run does not stand in its way.
	*/
	var LIMITS = {
		live: 3,
		wallMs: 6e5,
		textMax: 1048576,
		holdMs: 2e4,
		keepMs: 12e4,
		pieceMax: 6e4,
		promptMax: 524288
	};
	/** How long text is let gather before an ask that waited for it is answered. */
	var GATHER_MS = 60;
	function fail$2(code, message, data) {
		throw new lume.LumeError(code, message, data);
	}
	function messageOf$1(error) {
		return error instanceof Error ? error.message : String(error);
	}
	/**
	* The answer to an agent's question by a run's rule: the option that says no once, or
	* else that the question was dropped; the option that says yes once only where the run
	* leaves it to a profile that lets edits through.
	*/
	function answerFor(request, allow, profile) {
		const options = Array.isArray(request.options) ? request.options : [];
		if (allow === "profile" && profile?.mode === "auto") {
			const yes = options.find((option) => option.kind === "allow_once");
			if (yes) return {
				outcome: "selected",
				optionId: yes.optionId
			};
		}
		const no = options.find((option) => option.kind === "reject_once");
		return no ? {
			outcome: "selected",
			optionId: no.optionId
		} : { outcome: "cancelled" };
	}
	var Runs = class {
		env;
		limits;
		runs = /* @__PURE__ */ new Map();
		serial = 0;
		constructor(env, limits = LIMITS) {
			this.env = env;
			this.limits = limits;
		}
		/** How many runs are under way. */
		get live() {
			let count = 0;
			for (const run of this.runs.values()) if (run.state === "running") count += 1;
			return count;
		}
		/**
		* Starts a run and gives its ticket at once. What goes wrong with what was asked for
		* is thrown here; what goes wrong with the agent is the run's own end.
		*/
		async start(args) {
			const prompt = typeof args.prompt === "string" ? args.prompt : "";
			if (prompt.trim() === "") fail$2("invalid", "A run has a prompt.");
			if (prompt.length > this.limits.promptMax) fail$2("too_large", "That is more than a run is given at once.");
			const workspace = await this.env.workspace();
			const named = typeof args.cwd === "string" && args.cwd !== "" ? args.cwd : void 0;
			const machine = named !== void 0 ? args.machine : workspace.root !== void 0 ? workspace.machine : void 0;
			const picked = await this.pick(args, machine);
			const cwd = named ?? workspace.root ?? await this.env.folder();
			if (!cwd) fail$2(ERRORS.noFolder, "There is no folder to work in: name one, or set the workspace's folder.");
			if (this.live >= this.limits.live) fail$2(ERRORS.busy, `${this.limits.live} runs are under way already. Wait for one to end.`);
			this.serial += 1;
			const run = {
				ticket: `r${Date.now().toString(36)}${this.serial.toString(36)}${Math.floor(Math.random() * 46656).toString(36)}`,
				allow: args.allow === "profile" ? "profile" : "deny",
				profile: picked.profile,
				state: "running",
				text: "",
				stop: void 0,
				code: void 0,
				kind: void 0,
				message: void 0,
				link: null,
				starting: null,
				session: void 0,
				asking: false,
				waiters: /* @__PURE__ */ new Set(),
				wallTimer: null,
				dropTimer: null
			};
			this.runs.set(run.ticket, run);
			run.wallTimer = lume.timers.setTimeout(() => {
				run.wallTimer = null;
				this.finish(run, "failed", {
					stop: "time_limit",
					message: `The run was stopped: it took longer than ${Math.round(this.limits.wallMs / 6e4)} minutes.`
				});
			}, this.limits.wallMs);
			this.go(run, picked.agent, cwd, machine, prompt);
			return {
				ticket: run.ticket,
				agent: picked.agent.id,
				...picked.profile ? { profile: picked.profile.id } : {}
			};
		}
		/**
		* The text of a run since `after`, held open a while when there is none yet and the
		* run goes on. With `cancel` the run is stopped first.
		*/
		async step(ticket, after = 0, cancel = false) {
			const run = this.runs.get(ticket);
			if (!run) fail$2("not_found", "There is no such run: it never was, or it ended a while ago.");
			if (cancel) this.finish(run, "cancelled", {});
			const from = Math.max(0, Math.min(Number.isFinite(after) ? Math.floor(after) : 0, run.text.length));
			if (run.state === "running" && run.text.length <= from) {
				await new Promise((resolve) => {
					let timer = null;
					const wake = () => {
						run.waiters.delete(wake);
						if (timer !== null) lume.timers.clearTimeout(timer);
						resolve();
					};
					timer = lume.timers.setTimeout(() => {
						timer = null;
						wake();
					}, this.limits.holdMs);
					run.waiters.add(wake);
				});
				if (run.state === "running") await new Promise((resolve) => lume.timers.setTimeout(() => resolve(), GATHER_MS));
			}
			const text = run.text.slice(from, from + this.limits.pieceMax);
			const at = from + text.length;
			if (run.state === "running" || at < run.text.length) return {
				state: "running",
				text,
				at
			};
			return {
				state: run.state,
				text,
				at,
				...run.stop !== void 0 ? { stop: run.stop } : {},
				...run.code !== void 0 ? { code: run.code } : {},
				...run.kind !== void 0 ? { kind: run.kind } : {},
				...run.message !== void 0 ? { message: run.message } : {}
			};
		}
		/** Every run is stopped, as the plugin stops. */
		shutdown() {
			for (const run of this.runs.values()) {
				this.finish(run, "cancelled", { message: "The plugin was stopped." });
				if (run.dropTimer !== null) lume.timers.clearTimeout(run.dropTimer);
			}
			this.runs.clear();
		}
		/** The agent and profile a run is with, from what was asked for. */
		async pick(args, machine) {
			const config = await this.env.config();
			const workspace = await this.env.workspace();
			const agents = agentsOf(config).filter((agent) => enabled(config, workspace.key, agent.id));
			let agent;
			let profile = null;
			if (args.profile !== void 0) {
				profile = profileOf(config, args.profile);
				if (!profile) fail$2(ERRORS.noProfile, `There is no profile called ${args.profile}.`);
				agent = agents.find((one) => one.id === profile?.agent) ?? null;
				if (!agent) fail$2(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
			} else {
				const job = args.job ?? "sessions";
				const found = await Promise.all(agents.map((one) => this.env.found(one, machine)));
				const usable = (one) => {
					const at = agents.findIndex((other) => other.id === one.id);
					return one.acp !== null && at >= 0 && (found[at]?.acp === true || found[at]?.unknown === true);
				};
				const resolved = resolve(config, workspace.key, "ui", job, usable);
				if (job !== "sessions" && !resolved.profile) fail$2(ERRORS.jobOff, "No profile is chosen for that kind of work, so it is not done.", { job });
				agent = resolved.agent;
				profile = resolved.profile;
				if (!agent) fail$2(ERRORS.notInstalled, "There is no agent to run: none is turned on.");
			}
			if (!agent.acp) fail$2(ERRORS.notInstalled, `${agent.label} can only be used in a terminal: it has no program set that speaks for it.`, agent.install ? { install: agent.install } : void 0);
			return {
				agent,
				profile
			};
		}
		async go(run, agent, cwd, machine, prompt) {
			const over = () => run.state !== "running";
			const launch = chatLaunch(agent, run.profile);
			const command = launch.command;
			if (!command) {
				this.finish(run, "failed", {
					kind: ERRORS.notInstalled,
					message: `${agent.label} has no program set that speaks for it.`
				});
				return;
			}
			const conv = new Conversation();
			let link;
			try {
				link = await openLink({
					...agent,
					acp: command
				}, cwd, launch.env, machine, {
					update: (session, update) => {
						if (over() || run.session !== void 0 && session !== run.session) return;
						this.took(run, conv, update);
					},
					permission: async (request) => over() ? { outcome: "cancelled" } : answerFor(request, run.allow, run.profile),
					ended: (code, said) => {
						this.finish(run, "failed", {
							...code === null ? {} : { code },
							kind: ERRORS.protocol,
							message: `${agent.label}'s program ended${code === null ? "" : ` with code ${code}`}.${said !== "" ? `\n${said}` : ""}`
						});
					},
					spawned: (kill) => {
						if (over()) kill();
						else run.starting = kill;
					}
				});
			} catch (error) {
				run.starting = null;
				const kind = error instanceof LinkFailure ? error.kind : "failed";
				const said = error instanceof LinkFailure && error.stderrTail !== "" ? `\n${error.stderrTail}` : "";
				if (kind === "denied") this.finish(run, "failed", {
					kind: ERRORS.notAllowed,
					message: `Lume has not been allowed to run \`${command.program}\` for this plugin. Allow it in the plugin's settings view.`
				});
				else if (kind === "not_found") this.finish(run, "failed", {
					kind: ERRORS.notInstalled,
					message: `\`${command.program}\` was not found on this machine.${agent.install ? ` Install it with: ${agent.install}` : ""}`
				});
				else this.finish(run, "failed", {
					kind: ERRORS.protocol,
					message: `${agent.label} could not be started: ${messageOf$1(error)}${said}`
				});
				return;
			}
			run.starting = null;
			if (over()) {
				link.stop("the run was over before its agent answered");
				return;
			}
			run.link = link;
			try {
				const opened = await openSession(link.client, {
					cwd,
					fromTerminal: false,
					label: agent.label
				}, {
					conv,
					session: (id) => {
						run.session = id;
					},
					now: () => Date.now(),
					live: () => !over()
				});
				if (over()) return;
				if (opened.kind === "sign-in") {
					this.finish(run, "failed", {
						kind: ERRORS.signIn,
						message: `${agent.label} wants you to sign in first.` + (opened.failed !== void 0 ? ` Signing in did not work: ${opened.failed}.` : "") + (agent.tui.program !== "" ? ` Run \`${agent.tui.program}\` in a terminal once and sign in, or open a chat with it in Lume, then run this again.` : " Open a chat with it in Lume and sign in there, then run this again.")
					});
					return;
				}
				run.session = opened.session;
				conv.setup(opened.setup);
				if (run.profile) {
					await applyProfile({
						agent,
						profile: run.allow === "deny" && run.profile.mode === "auto" ? {
							...run.profile,
							mode: "ask"
						} : run.profile,
						client: link.client,
						session: opened.session,
						conv,
						before: launch.skipped,
						live: () => !over()
					});
					if (over()) return;
				}
				const said = [];
				const notes = run.profile?.notes;
				if (notes) said.push({
					type: "text",
					text: `${notes.trimEnd()}\n\n`
				});
				said.push({
					type: "text",
					text: prompt
				});
				run.asking = true;
				const { reason } = await link.client.prompt(opened.session, said);
				run.asking = false;
				if (over()) return;
				if (reason === "cancelled") this.finish(run, "cancelled", { stop: reason });
				else this.finish(run, "done", { stop: reason });
			} catch (error) {
				run.asking = false;
				if (over()) return;
				if (error instanceof RpcFailure && error.code === -32e3) return;
				const said = link.stderr();
				this.finish(run, "failed", {
					kind: ERRORS.protocol,
					message: `${agent.label} could not finish: ${messageOf$1(error)}${said !== "" ? `\n${said}` : ""}`
				});
			}
		}
		/** Something the agent said: its answer's text is kept, and what it offers followed. */
		took(run, conv, update) {
			const kind = update.sessionUpdate;
			if (kind === "current_mode_update" || kind === "config_option_update") {
				conv.apply(update, Date.now());
				return;
			}
			if (kind !== "agent_message_chunk" || !run.asking) return;
			const content = update.content;
			if (!content || content.type !== "text" || typeof content.text !== "string" || content.text === "") return;
			const room = this.limits.textMax - run.text.length;
			if (content.text.length <= room) {
				run.text += content.text;
				this.wake(run);
				return;
			}
			run.text += content.text.slice(0, Math.max(0, room));
			const mib = this.limits.textMax / 1048576;
			run.text += `\n[Stopped here: a run collects ${Number.isInteger(mib) ? `${mib} MiB` : `${this.limits.textMax} characters`} of text at most.]\n`;
			this.finish(run, "done", { stop: "output_limit" });
		}
		wake(run) {
			for (const waiter of [...run.waiters]) waiter();
		}
		/** A run ends, once: its agent is let go of, and whoever waits for its text is told. */
		finish(run, state, with_) {
			if (run.state !== "running") return;
			run.state = state;
			run.stop = with_.stop;
			run.code = with_.code;
			run.kind = with_.kind;
			run.message = with_.message;
			if (run.wallTimer !== null) {
				lume.timers.clearTimeout(run.wallTimer);
				run.wallTimer = null;
			}
			const link = run.link;
			const starting = run.starting;
			run.link = null;
			run.starting = null;
			starting?.();
			if (link) {
				if (run.asking && run.session !== void 0) try {
					link.client.cancel(run.session);
				} catch {}
				link.stop(`the run ${state === "done" ? "ended" : `was ${state}`}`, run.session).catch(() => {});
			}
			this.wake(run);
			run.dropTimer = lume.timers.setTimeout(() => {
				run.dropTimer = null;
				this.runs.delete(run.ticket);
			}, this.limits.keepMs);
		}
	};
	/** The kinds of tool that change files. */
	var CHANGES = /* @__PURE__ */ new Set([
		"edit",
		"delete",
		"move"
	]);
	/**
	* How a conversation stands. `turned` says it has had a turn: the user sent it something.
	* - In a turn: waiting while a question to the user is open, else working.
	* - Its agent ready after a turn: done, until the next turn, whether the user looked at
	*   it or not. It is ready for the user's next message, and is shown so.
	* - Before its agent runs, before its first turn, or with its program ended: idle.
	*/
	function chatState(phase, questions, turned) {
		if (phase === "working") return questions > 0 ? "wait" : "work";
		return phase === "ready" && turned ? "done" : "idle";
	}
	/**
	* How an agent in a terminal stands, by what its program said and the bell.
	* - Working: work. Blocked, or a bell rung since the user last looked: wait.
	* - Done: done, until it works again, whether the user looked at it or not.
	* - Failed, and not looked at since: wait, as something that wants the user.
	* - Anything else: idle.
	*/
	function terminalState(status, bellAt, seenAt) {
		if (status?.state === "blocked") return {
			state: "wait",
			since: status.since
		};
		if (unseen(bellAt, seenAt) && status?.state !== "working") return {
			state: "wait",
			...bellAt === void 0 ? {} : { since: bellAt }
		};
		if (status?.state === "working") return {
			state: "work",
			since: status.since
		};
		if (status?.state === "done") return {
			state: "done",
			since: status.since
		};
		if (status?.state === "error" && unseen(status.since, seenAt)) return {
			state: "wait",
			since: status.since
		};
		return { state: "idle" };
	}
	/**
	* What an agent's terminal title says of its work, for an agent that says it there and not
	* in a status report. Claude Code puts a mark before its title: one that turns (two half
	* circles, braille dots in older versions, `>` where it draws plain text) while it works,
	* and a star (`✳`, or `*`) while it waits for the user.
	*/
	function titleWork(agent, title) {
		if (agent !== "claude" || title === void 0) return void 0;
		const mark = /^(\S) /u.exec(title)?.[1];
		if (mark === void 0) return void 0;
		if (/^[\u25D0-\u25D3\u2800-\u28FF>]$/u.test(mark)) return "working";
		if (mark === "✳" || mark === "*") return "idle";
	}
	/**
	* The work of agents whose titles say it, as a status report would: working since the
	* title began to say so, and done from when it stopped, so that a turn that ended while
	* the user looked elsewhere is told as done.
	*/
	var TitleWork = class {
		known = /* @__PURE__ */ new Map();
		/** How a session stands by its title now; nothing where its title says nothing. */
		read(key, work, now) {
			if (work === void 0) return void 0;
			const working = work === "working";
			const before = this.known.get(key);
			const next = before === void 0 ? {
				working,
				since: now,
				worked: false
			} : before.working === working ? before : {
				working,
				since: now,
				worked: before.worked || before.working
			};
			this.known.set(key, next);
			if (next.working) return {
				state: "working",
				since: next.since
			};
			return next.worked ? {
				state: "done",
				since: next.since
			} : {
				state: "idle",
				since: next.since
			};
		}
		/** Lets go of the sessions no longer listed. */
		keep(keys) {
			const kept = new Set(keys);
			for (const key of [...this.known.keys()]) if (!kept.has(key)) this.known.delete(key);
		}
	};
	function unseen(at, seenAt) {
		return at !== void 0 && (seenAt === void 0 || seenAt < at);
	}
	/** The files the tools of these blocks changed, each once, in the order first changed. */
	function changed(blocks, under) {
		const paths = /* @__PURE__ */ new Set();
		for (const block of blocks) {
			if (block.t !== "tool" || !CHANGES.has(block.kind)) continue;
			if (under !== void 0 && block.parent !== under) continue;
			for (const place of block.locations) {
				if (paths.size >= 500) return [...paths];
				paths.add(place.path);
			}
		}
		return [...paths];
	}
	/** Every file the conversation's tools changed, its subagents' included. */
	function touchedOf(blocks) {
		return changed(blocks);
	}
	/** The subagents a conversation's agent started, in the order they began. */
	function subsOf(blocks) {
		const subs = [];
		for (const block of blocks) {
			if (block.t !== "tool" || block.sub === void 0) continue;
			const finished = block.status === "ok" || block.status === "fail";
			subs.push({
				key: block.id,
				title: block.title,
				state: finished ? "done" : "work",
				since: finished ? block.sub.at + (block.ms ?? 0) : block.sub.at,
				touched: changed(blocks, block.id)
			});
		}
		return subs;
	}
	/**
	* When each session came to the state it is in, for those whose state says no time of
	* its own: kept by key, and taken to be now the first time a state is seen.
	*/
	var Since = class {
		known = /* @__PURE__ */ new Map();
		of(key, state, now, given) {
			const before = this.known.get(key);
			const since = given ?? (before?.state === state ? before.since : now);
			this.known.set(key, {
				state,
				since
			});
			return since;
		}
		/** Forgets the sessions that are not among these. */
		keep(keys) {
			const kept = new Set(keys);
			for (const key of [...this.known.keys()]) if (!kept.has(key)) this.known.delete(key);
		}
	};
	/**
	* What each chat's tools changed, and its subagents, by the chat's key. A chat whose pane
	* is out of sight lets go of its conversation after a while; what it had changed is still
	* told from here, for as long as the chat is listed.
	*/
	var LastWork = class {
		known = /* @__PURE__ */ new Map();
		/**
		* From the conversation's blocks while it is there, else as it last had them. With
		* whether it has had a turn: a chat let go of after its turn is still ready for the next.
		*/
		of(key, blocks) {
			const { subs, touched, turned } = this.read(key, blocks);
			return {
				subs,
				touched,
				turned
			};
		}
		/** What the agent last said, from the blocks while they are there, else as it last was. */
		reply(key, blocks) {
			return this.read(key, blocks).reply;
		}
		read(key, blocks) {
			if (blocks === null) return this.known.get(key) ?? {
				subs: [],
				touched: [],
				reply: "",
				turned: false
			};
			const work = {
				subs: subsOf(blocks),
				touched: touchedOf(blocks),
				reply: replyOf(blocks),
				turned: blocks.some((block) => block.t === "user")
			};
			this.known.set(key, work);
			return work;
		}
		/** Lets go of the chats no longer listed. */
		keep(keys) {
			const kept = new Set(keys);
			for (const key of [...this.known.keys()]) if (!kept.has(key)) this.known.delete(key);
		}
	};
	/** What the agent said in the last turn: its text after the user's last message, as it wrote it. */
	function replyOf(blocks) {
		let start = 0;
		for (let at = blocks.length - 1; at >= 0; at -= 1) if (blocks[at]?.t === "user") {
			start = at + 1;
			break;
		}
		const said = [];
		for (const block of blocks.slice(start)) if (block.t === "text") said.push(block.md);
		return said.join("\n\n");
	}
	// src/host/services.ts
	/**
	* What other plugins are told they can address: the agent sessions that are open, what
	* a new one can be started with, and the profile each kind of work uses. Nothing here
	* calls anything: the plugin's code gathers what is open and asks these to shape it.
	*/
	/** Where a session is, as Lume gives it, if that is another machine. */
	function elsewhereOf(place) {
		const told = typeof place === "object" && place !== null ? place : {};
		const machine = told["machine"];
		if (typeof machine !== "string" || machine === "") return void 0;
		const label = typeof told["label"] === "string" && told["label"] !== "" ? told["label"] : machine;
		const folder = told["folder"];
		return {
			machine,
			label,
			...typeof folder === "string" && folder !== "" ? { folder } : {}
		};
	}
	/** An agent's name, with the machine it is on where that is another: "Claude Code on devbox". */
	function namedWith(label, place) {
		return place === void 0 ? label : `${label} on ${place.label}`;
	}
	/**
	* Whether an agent can run where a terminal or a folder is: on this machine, and in a
	* distribution of WSL, which Lume reaches from this machine with the agent's input open.
	* Over SSH and on a Rex server it cannot.
	*/
	function runsIn(place) {
		return place === void 0 || place.machine.startsWith("wsl:");
	}
	/**
	* The program a command line runs: its first word after any `NAME=value` and the words
	* that only run what follows (`exec`, `env`, `command`, `nohup`, `time`), without its
	* folder or quotes.
	*/
	function programOfLine(line) {
		const words = line.trim().split(/\s+/);
		for (const word of words) {
			if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(word)) continue;
			if ([
				"exec",
				"env",
				"command",
				"nohup",
				"time"
			].includes(word)) continue;
			const name = word.replace(/^["']+|["']+$/g, "").replace(/\\/g, "/").split("/").pop() ?? "";
			return name === "" ? void 0 : name;
		}
	}
	/**
	* The failure of something that would run an agent for a terminal or a folder of a
	* machine it cannot run on. A folder there is not one here: nothing is started, and
	* nothing falls back to a folder of this machine.
	*/
	function cannotRunThere(what, place) {
		fail$1(ERRORS.elsewhere, `${what} cannot run on ${place.label}: agents run on this machine and in WSL only.`, {
			machine: place.machine,
			label: place.label
		});
	}
	/**
	* The machine a caller named, as `machine` (and `label`) beside the rest of what it
	* asks: a folder there, which this plugin cannot work in.
	*/
	function askedElsewhere(asked) {
		return elsewhereOf({
			machine: asked["machine"],
			label: asked["label"]
		});
	}
	var WORK_JOBS = [
		"review",
		"commit",
		"pr"
	];
	/** Whether an agent can be shown as a chat, from which of its programs were found. */
	function chatReady(agent, found) {
		return agent.acp !== null && (found?.acp === true || found?.unknown === true);
	}
	/** Whether an agent's own program can be run in a terminal, from which of its programs were found. */
	function terminalReady(found) {
		return found?.tui === true || found?.unknown === true;
	}
	/**
	* What a new session in a folder can be: each agent turned on here whose programs were
	* found on the folder's machine, as a chat where what speaks for it is there, and in a
	* terminal where its own program is. The agent new sessions use comes first, with the
	* profile chosen for them. One that may or may not be there is left out, so that no
	* choice is one that cannot open.
	*/
	function choicesOf(config, workspace, found) {
		const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
		const chat = (agent) => agent.acp !== null && found(agent)?.acp === true;
		const terminal = (agent) => found(agent)?.tui === true;
		const first = resolve(config, workspace, "ui", "sessions", (agent) => chat(agent) || terminal(agent));
		const ordered = first.agent ? [first.agent, ...agents.filter((agent) => agent.id !== first.agent?.id)] : agents;
		const choices = [];
		for (const agent of ordered) {
			const profile = first.profile && first.profile.agent === agent.id ? { profile: first.profile.id } : {};
			if (chat(agent)) choices.push({
				agent: agent.id,
				...profile,
				label: agent.label,
				form: "chat"
			});
			if (terminal(agent)) choices.push({
				agent: agent.id,
				...profile,
				label: agent.label,
				form: "terminal"
			});
		}
		return choices;
	}
	/** What a new session can be: the profiles first, then the agents, each usable as a chat. */
	function startsOf(config, workspace, found) {
		const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id) && chatReady(agent, found(agent)));
		return [...config.profiles.filter((profile) => agents.some((agent) => agent.id === profile.agent)).map((profile) => ({
			profile: profile.id,
			agent: profile.agent,
			label: profile.name
		})), ...agents.map((agent) => ({
			agent: agent.id,
			label: agent.label
		}))];
	}
	/** The profile each kind of work uses here, where one is chosen and is there. */
	function jobsOf(config, workspace) {
		const uses = usesFor(config, workspace);
		const jobs = {};
		for (const job of WORK_JOBS) {
			const profile = profileOf(config, uses[job]);
			if (profile && enabled(config, workspace, profile.agent)) jobs[job] = {
				profile: profile.id,
				label: profile.name
			};
		}
		return jobs;
	}
	function fail$1(code, message, data) {
		throw new lume.LumeError(code, message, data);
	}
	/**
	* What a new session is started with: the profile that was named, or else the named
	* agent, or else the one the named kind of work uses, or else what new sessions use. A
	* kind of work named with an agent only says what the session is for. It must be an
	* agent that can be shown as a chat, or for a terminal one whose own program is there.
	*/
	function pickStart(config, workspace, found, args) {
		const agents = agentsOf(config).filter((agent) => enabled(config, workspace, agent.id));
		const inTerminal = args.form === "terminal";
		const usable = (agent) => inTerminal ? terminalReady(found(agent)) : chatReady(agent, found(agent));
		let agent = null;
		let profile = null;
		if (args.profile !== void 0) {
			profile = profileOf(config, args.profile);
			if (!profile) fail$1(ERRORS.noProfile, `There is no profile called ${args.profile}.`);
			agent = agents.find((one) => one.id === profile?.agent) ?? null;
			if (!agent) fail$1(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
		} else if (args.agent !== void 0) {
			agent = agents.find((one) => one.id === args.agent) ?? null;
			if (!agent) fail$1(ERRORS.unknown, `There is no agent called ${args.agent}, or it is turned off.`);
		} else if (args.job !== void 0 && args.job !== "sessions") {
			const resolved = resolve(config, workspace, "ui", args.job, usable);
			if (!resolved.profile || !resolved.agent) fail$1(ERRORS.jobOff, `No profile is chosen for ${JOB_LABELS[args.job].toLowerCase()}, so it is not done.`, { job: args.job });
			agent = resolved.agent;
			profile = resolved.profile;
		} else {
			const resolved = resolve(config, workspace, "ui", "sessions", usable);
			agent = resolved.agent;
			profile = resolved.profile;
			if (!agent) fail$1(ERRORS.notInstalled, "There is no agent to start: none is turned on.");
		}
		if (!usable(agent) && inTerminal) fail$1(ERRORS.notInstalled, `${agent.label} cannot be opened in a terminal here: \`${agent.tui.program}\` was not found.`);
		if (!usable(agent)) fail$1(ERRORS.notInstalled, `${agent.label} cannot be shown as a chat here: the program that speaks for it was not found.`, agent.install ? { install: agent.install } : void 0);
		return {
			agent,
			profile
		};
	}
	/** The most of a message that the question about sending it shows. */
	var SHOWN_MAX = 600;
	/** The start of a message, as the user is shown it before it is sent to a chat. */
	function shownText(text) {
		const trimmed = text.trim();
		if (trimmed.length <= SHOWN_MAX) return trimmed;
		return `${trimmed.slice(0, SHOWN_MAX)}…\n\n(${trimmed.length - SHOWN_MAX} more characters)`;
	}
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
	/** What the user set up in the plugin's own view, as it is kept. */
	var stored = null;
	/** That, with the profiles and jobs of the configuration file laid over it. */
	var merged = null;
	async function storedConfig() {
		if (stored === null) stored = cleanConfig(await lume.kv.get(CONFIG_KEY).catch(() => null));
		return stored;
	}
	async function fromFile() {
		if (merged === null) {
			const kept = await storedConfig();
			const settings = record(await lume.settings.get().catch(() => null));
			merged = withFile(kept, settings["profiles"], settings["jobs"]);
		}
		return merged;
	}
	async function readConfig() {
		return (await fromFile()).config;
	}
	/**
	* The workspace in use. One whose terminals start in a distribution of WSL has its folder
	* there: `machine` names the distribution, and its agents run there too.
	*/
	async function workspace() {
		const current = await lume.workspace.current();
		const host = current.root ? (await lume.workspace.list().catch(() => [])).find((one) => one.current)?.host : void 0;
		return {
			key: workspaceKey(current),
			name: current.name,
			...current.root ? { root: current.root } : {},
			...host?.startsWith("wsl:") ? { machine: host } : {}
		};
	}
	/** Kept once the warning about a mode that asks nothing was put away. */
	var AUTO_WARNED_KEY = "auto-warned";
	async function prefs() {
		return {
			diffLayout: record(await lume.settings.get().catch(() => null))["diff-layout"] === "split" ? "split" : "unified",
			autoWarned: await lume.kv.get(AUTO_WARNED_KEY).catch(() => null) === true
		};
	}
	async function fallbackView() {
		return await lume.settings.get("default-view").catch(() => null) === "terminal" ? "terminal" : "ui";
	}
	/**
	* Whether each program was found, what it said its version is, and when that was looked
	* at, by the machine it was looked for on (nothing for this one) and its name.
	*/
	var looked = /* @__PURE__ */ new Map();
	var LOOK_AGAIN_MS = 12e4;
	/** The first line a program answered `--version` with, where it is short enough to be one. */
	function versionOf(said) {
		const line = said.trim().split(/\r?\n/)[0]?.trim() ?? "";
		return line !== "" && line.length <= 60 ? line : void 0;
	}
	/**
	* Whether a program is on this machine, or on another one it may be run on (a
	* distribution of WSL): null when the plugin may not run it there, or that machine
	* cannot be reached now. Nothing asks the user here: a machine they have not let the
	* plugin run programs on stays unknown until they do.
	*/
	async function onMachine(program, machine) {
		const key = `${machine ?? ""}|${program}`;
		const known = looked.get(key);
		if (known && Date.now() - known.at < LOOK_AGAIN_MS) return known;
		let found;
		let version;
		try {
			const answered = await lume.process.run(program, ["--version"], {
				timeoutMs: machine === void 0 ? 4e3 : 1e4,
				stdin: "",
				maxOutput: 4096,
				...machine === void 0 ? {} : { machine }
			});
			found = true;
			version = versionOf(String(record(answered)["stdout"] ?? ""));
		} catch (error) {
			const code = codeOf(error);
			found = MISSING.has(code) ? false : UNKNOWN.has(code) ? null : true;
		}
		const seen = {
			at: Date.now(),
			found,
			...version !== void 0 ? { version } : {}
		};
		looked.set(key, seen);
		return seen;
	}
	/** The failures that say a program is not there. */
	var MISSING = /* @__PURE__ */ new Set(["not_found", "program_missing"]);
	/** The failures that leave it unknown: the plugin may not run it, or the machine cannot be asked now. */
	var UNKNOWN = /* @__PURE__ */ new Set([
		"denied",
		"machine_not_allowed",
		"not_connected",
		"sign_in",
		"cannot_run",
		"unavailable"
	]);
	/** Forgets what was found on a machine, once the user let the plugin run programs there. */
	function lookAgainOn(machine) {
		for (const key of [...looked.keys()]) if (key.startsWith(`${machine}|`)) looked.delete(key);
	}
	async function foundOf(agent, machine) {
		const tui = await onMachine(agent.tui.program, machine);
		let acp = false;
		for (const program of agent.acp ? [agent.acp.program, ...agent.acpFallbacks ?? []] : []) {
			acp = program === agent.tui.program ? tui.found : (await onMachine(program, machine)).found;
			if (acp !== false) break;
		}
		return {
			tui: tui.found === true,
			acp: acp === true,
			...tui.found === null || acp === null ? { unknown: true } : {},
			...tui.version !== void 0 ? { version: tui.version } : {}
		};
	}
	var OFFERS_KEY = "offers";
	var offers = null;
	async function readOffers() {
		if (offers === null) offers = record(await lume.kv.get(OFFERS_KEY).catch(() => null));
		return offers;
	}
	/** A running agent said what it offers: kept, for choosing a profile's settings from. */
	async function keepOffer(agent, provider, offer) {
		const all = await readOffers();
		const key = `${agent}|${provider}`;
		const next = {
			models: offer.models.slice(0, 600),
			modes: [...offer.modes],
			efforts: [...offer.efforts]
		};
		const before = all[key];
		if (before && JSON.stringify({
			...before,
			at: 0
		}) === JSON.stringify({
			at: 0,
			...next
		})) return;
		all[key] = {
			at: Date.now(),
			...next
		};
		await lume.kv.set(OFFERS_KEY, all);
		await postSettings();
	}
	async function settingsSnapshot() {
		const file = await fromFile();
		const current = file.config;
		const here = await workspace();
		const agents = agentsOf(current);
		const found = await Promise.all(agents.map((agent) => foundOf(agent)));
		const distros = (await lume.machines.list().catch(() => [])).filter((one) => one.kind === "wsl").map((one) => ({
			machine: one.machine,
			label: one.label,
			allowed: one.allowed
		}));
		const places = await Promise.all(agents.map(async (agent) => {
			const there = [];
			for (const distro of distros) if (distro.allowed && (await onMachine(agent.tui.program, distro.machine)).found === true) there.push(distro.label);
			return there;
		}));
		const rows = agents.map((agent, index) => {
			const original = BUILT_IN.find((one) => one.id === agent.id);
			const changed = original !== void 0 && JSON.stringify(original) !== JSON.stringify(agent);
			const hereOn = current.workspaces[here.key]?.enabled?.[agent.id];
			const known = catalogueOf(agent.id);
			const state = agentState(found[index]);
			return {
				agent,
				...changed ? { original } : {},
				enabled: current.agents[agent.id]?.enabled !== false,
				...hereOn !== void 0 ? { enabledHere: hereOn } : {},
				found: found[index],
				state,
				...state === "limited" && agent.acp ? { needs: {
					bin: agent.acp.program,
					...agent.install ? { install: agent.install } : {}
				} } : {},
				...known?.installTui ? { installTui: known.installTui } : {},
				providers: known?.providers ?? [],
				...(places[index] ?? []).length > 0 ? { places: places[index] } : {}
			};
		});
		const usable = (agent) => {
			const row = rows.find((one) => one.agent.id === agent.id);
			return row !== void 0 && (row.found.acp || row.found.tui);
		};
		const fallback = await fallbackView();
		const resolved = resolve(current, here.key, fallback, "sessions", usable);
		return {
			config: current,
			agents: rows,
			workspace: here,
			resolved: {
				...resolved.agent ? { agent: resolved.agent.id } : {},
				...resolved.profile ? { profile: resolved.profile.id } : {},
				view: resolved.view
			},
			fallbackView: fallback,
			providers: PROVIDERS,
			lists: profileLists(agents, await readOffers()),
			fileJobs: file.jobs,
			problems: file.problems,
			...distros.length > 0 ? { distros } : {}
		};
	}
	/** A folder some terminal is in, for when the workspace has no folder of its own. */
	async function someFolder() {
		const cwd = (await lume.sessions.list().catch(() => [])).find((session) => !session.exited && session.cwd)?.cwd;
		return cwd ? folderOf(cwd) : void 0;
	}
	var RECENT_KEY = "recent-models";
	/** The most models that are kept as last picked, for each agent. */
	var RECENT_MAX = 4;
	/** The models that were last picked for each agent, newest first. */
	var recentModels = /* @__PURE__ */ new Map();
	lume.kv.get(RECENT_KEY).then((kept) => {
		for (const [agent, models] of Object.entries(record(kept))) {
			if (!Array.isArray(models) || recentModels.has(agent)) continue;
			recentModels.set(agent, models.filter((one) => typeof one === "string").slice(0, RECENT_MAX));
		}
	}).catch(() => {});
	var chats = new Chats({
		config: readConfig,
		workspace,
		found: foundOf,
		allowOn,
		prefs,
		folder: someFolder,
		offered: (agent, provider, offer) => {
			keepOffer(agent, provider, offer).catch(() => {});
		},
		recent: {
			of: (agent) => recentModels.get(agent) ?? [],
			picked: (agent, model) => {
				const before = recentModels.get(agent) ?? [];
				if (before[0] === model) return;
				recentModels.set(agent, [model, ...before.filter((one) => one !== model)].slice(0, RECENT_MAX));
				lume.kv.set(RECENT_KEY, Object.fromEntries(recentModels)).catch(() => {});
			}
		},
		changed: () => sessionsChanged(),
		terminals: (agent) => terminalHolds(agent),
		opened: () => offerSoon()
	});
	/** The runs that have no pane: a profile, one message, and the text of the answer. */
	var runs = new Runs({
		config: readConfig,
		workspace,
		found: foundOf,
		folder: someFolder
	});
	lume.onDeactivate(() => {
		chats.shutdown();
		runs.shutdown();
	});
	/** The program in the front of each session, as the sessions last reported it. */
	var front = /* @__PURE__ */ new Map();
	/**
	* The program of the command line each session's shell runs now, as it said. In WSL the
	* program in front is `wsl.exe` whatever runs inside: what the shell there said it runs
	* is how an agent there is known.
	*/
	var lines = /* @__PURE__ */ new Map();
	/**
	* The process of Claude Code in front of each session that runs one here, by session:
	* the file it keeps of itself says which of its sessions it is on.
	*/
	var livePids = /* @__PURE__ */ new Map();
	/** The agent's session each terminal is on, as the agent itself last said, by the terminal's session. */
	var onSession = /* @__PURE__ */ new Map();
	/** When each terminal came to the agent's session it is on, by pane: the later of two on one session is the second. */
	var cameAt = /* @__PURE__ */ new Map();
	/**
	* When the program in front of each terminal started, by the terminal's session, as far
	* as was seen while the plugin ran: what its shell said it started, or what came to the
	* front. `resumes` says the command line asked to go on with an earlier conversation.
	* A session that was there before the plugin started is not known here.
	*/
	var startedAt = /* @__PURE__ */ new Map();
	/** When each session was first heard of while it ran, by session; 0 for one that was there before the plugin. */
	var heardAt = /* @__PURE__ */ new Map();
	/** The arguments of a command line that go on with an earlier conversation. */
	var RESUMING = /(^|\s)(-c|--continue|-r|--resume|--session|--session-id)(\s|=|$)/;
	/** The programs whose process may be Claude Code's own: its program, or what runs it as a script. */
	var CLAUDE_HOSTS = /* @__PURE__ */ new Set([
		"claude",
		"node",
		"bun"
	]);
	/** How often the sessions of the programs of Claude Code that run are looked at again. */
	var LIVE_MS = 3e3;
	var liveTimer = null;
	/** Takes the process in front of a session from a report, where it may be Claude Code's. */
	function notePid(session, kind, details) {
		const told = record(details);
		const ahead = kind === "state" ? record(record(told["state"])["foreground"]) : told;
		const pid = ahead["pid"];
		const name = ahead["name"];
		if (typeof pid !== "number" || typeof name !== "string" || !CLAUDE_HOSTS.has(plain(name))) return;
		if (livePids.get(session) === pid) return;
		readLive(session, pid);
	}
	/** Reads which session the program of Claude Code with that process is on, for a terminal's session. */
	async function readLive(session, pid) {
		const id = await sessionOfProcess(pid);
		if (id === void 0) {
			if (livePids.get(session) === pid) {
				livePids.delete(session);
				if (onSession.delete(session)) sessionsChanged();
			}
			return;
		}
		livePids.set(session, pid);
		if (liveTimer === null) watchLive();
		if (onSession.get(session) === id) return;
		onSession.set(session, id);
		await liveMoved(session, id);
	}
	/** Looks at the sessions of the programs of Claude Code that run again in a while, while there are any. */
	function watchLive() {
		liveTimer = lume.timers.setTimeout(() => {
			liveTimer = null;
			Promise.all([...livePids].map(([session, pid]) => readLive(session, pid))).finally(() => {
				if (livePids.size > 0 && liveTimer === null) watchLive();
			});
		}, LIVE_MS);
	}
	/** A terminal's agent went to another of its sessions: its pane is known to have it now. */
	async function liveMoved(session, id) {
		const pane = (await lume.sessions.list().catch(() => [])).find((one) => one.session === session)?.pane;
		if (pane === void 0) return;
		cameAt.set(pane, Date.now());
		const known = (await paneRecords()).get(pane);
		if (known?.form === "terminal" && known.session !== id) await setRecord(pane, {
			...known,
			session: id
		});
		sessionsChanged();
		await checkTwice();
	}
	/**
	* The terminals that run an agent on a session that is known: by what the plugin opened
	* them with, or by what the agent itself said since.
	*/
	async function terminalHolds(agent) {
		const all = await paneRecords();
		const defs = agentsOf(await readConfig());
		const holds = [];
		for (const one of await terminalAgents().catch(() => [])) {
			if (one.agent === void 0 || agent !== void 0 && one.agent !== agent) continue;
			const known = all.get(one.pane);
			const session = onSession.get(one.session) ?? (known?.form === "terminal" ? known.session : void 0);
			if (session === void 0) continue;
			const label = known?.form === "terminal" ? defs.find((def) => def.id === known.agent)?.label : void 0;
			holds.push({
				pane: one.pane,
				agent: one.agent,
				session,
				title: label ?? one.title,
				...one.status?.state === "working" ? { busy: true } : {},
				...one.status?.state === "blocked" ? { waiting: true } : {}
			});
		}
		return holds;
	}
	/** The second copies the user was asked about, by pane and session: each is asked about once. */
	var warned = /* @__PURE__ */ new Set();
	/**
	* A terminal went to a session that another pane has: two programs that write the one
	* session write over each other, so the user is asked whether to go to the other pane.
	*/
	async function checkTwice() {
		const twice = twiceOpen(await chats.holds(), await terminalHolds(), (pane) => cameAt.get(pane) ?? 0);
		for (const one of twice) {
			const key = `${one.pane}\n${one.session}`;
			if (warned.has(key)) continue;
			warned.add(key);
			(async () => {
				if (await lume.ui.confirm("This session is open in another tab", `The ${one.otherKind === "chat" ? "chat" : "terminal"} in another tab has this session too. Two copies of one session write over each other's history, and each misses what the other does. Cancel keeps both.`, { confirm: "Go to the other tab" })) await lume.layout.apply({
					type: "focus",
					target: {
						type: "pane",
						pane: one.other
					}
				}).catch(() => {});
			})().catch(() => {});
		}
	}
	/** Takes what a session's shell said it runs, from a report of a command or of its whole state. */
	function noteLine(session, kind, details) {
		const told = record(details);
		const command = kind === "state" ? record(told["command"]) : told;
		const running = kind === "command_started" || kind === "state" && command["state"] === "running";
		const line = command["command"];
		const program = running && typeof line === "string" ? programOfLine(line) : void 0;
		const before = lines.get(session);
		if (program !== void 0) lines.set(session, program);
		else if (kind !== "state" || told["command"] !== void 0) lines.delete(session);
		if (kind === "command_started" && program !== void 0 && typeof line === "string") startedAt.set(session, {
			at: Date.now(),
			resumes: RESUMING.test(line),
			line: true
		});
		else if (kind === "command_finished" || kind === "state" && program === void 0 && told["command"] !== void 0) startedAt.delete(session);
		return lines.get(session) !== before;
	}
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
	var PANES_KEY = "panes";
	var records = null;
	async function paneRecords() {
		if (records === null) {
			const kept = record(await lume.kv.get(PANES_KEY).catch(() => null));
			const read = /* @__PURE__ */ new Map();
			for (const [pane, value] of Object.entries(kept)) {
				const one = record(value);
				const text = (key) => typeof one[key] === "string" ? { [key]: one[key] } : {};
				read.set(pane, {
					form: one["form"] === "ui" ? "ui" : "terminal",
					...text("agent"),
					...text("profile"),
					...text("chat"),
					...text("cwd"),
					...text("session"),
					...text("term"),
					...text("machine"),
					...text("name")
				});
			}
			records ??= read;
		}
		return records;
	}
	async function setRecord(pane, value) {
		const all = await paneRecords();
		if (value === null) {
			if (!all.delete(pane)) return;
		} else {
			if (JSON.stringify(all.get(pane)) === JSON.stringify(value)) return;
			all.set(pane, value);
		}
		sessionsChanged();
		await lume.kv.set(PANES_KEY, Object.fromEntries(all)).catch(() => {});
	}
	async function terminalAgents() {
		const names = await programNames();
		const defs = agentsOf(await readConfig());
		const all = await paneRecords();
		const sessions = await lume.sessions.list();
		/** The panes with a session, and whether its program still runs. */
		const live = /* @__PURE__ */ new Map();
		const found = [];
		for (const session of sessions) {
			if (!session.pane) continue;
			live.set(session.pane, !session.exited || live.get(session.pane) === true);
			if (session.exited) continue;
			const known = all.get(session.pane);
			if (known?.form === "terminal" && known.term !== session.session) await setRecord(session.pane, {
				...known,
				term: session.session
			});
			const def = known?.form === "terminal" ? defs.find((one) => one.id === known.agent) : void 0;
			const running = [
				front.get(session.session),
				lines.get(session.session),
				session.program
			].filter((program) => typeof program === "string").map(plain);
			const program = def ? plain(def.tui.program) : running.find((name) => names.includes(name));
			if (program === void 0) continue;
			const agent = def ?? defs.find((one) => plain(one.tui.program) === program);
			const place = elsewhereOf(session.place);
			found.push({
				pane: session.pane,
				program,
				title: session.title ?? program,
				...session.cwd ? { cwd: session.cwd } : {},
				...place ? { place } : {},
				...agent ? { agent: agent.id } : {},
				session: session.session,
				...session.status ? { status: {
					state: session.status.state,
					since: session.status.since
				} } : {}
			});
		}
		for (const [pane, known] of [...all]) {
			if (known.form !== "terminal" || live.get(pane) === true) continue;
			let gone = live.get(pane) === false || known.term !== void 0;
			if (!gone) gone = await showPicture(pane, known.agent).then(() => false, () => true);
			if (gone) await setRecord(pane, null);
		}
		return found;
	}
	/** The picture a pane is known by, in its header, its tab and the corner: the agent's. */
	function showPicture(pane, agent) {
		return lume.layout.apply({
			type: "pane_icon",
			pane,
			icon: pictureOf(agent)
		});
	}
	var HEADERS_KEY = "headers";
	/** What the header of each agent's pane shows now, by pane. */
	var headers = null;
	/**
	* Shows the plugin's things in the header of an agent's pane: the switch between its
	* two forms with the one in use lit, where the agent has both; in a chat whose agent can
	* list its sessions, the button that shows them; and the settings.
	*/
	async function showHeader(pane, form, both, sessions = false) {
		headers ??= /* @__PURE__ */ new Map();
		const listed = form === "ui" && sessions;
		const shown = `${form}:${both}:${listed}`;
		if (headers.get(pane) === shown) return;
		headers.set(pane, shown);
		if (both) await lume.status.set("view", { selected: form }, pane).catch(() => {});
		else await lume.status.clear("view", pane).catch(() => {});
		if (listed) await lume.status.set("sessions", { tooltip: "Sessions" }, pane).catch(() => {});
		else await lume.status.clear("sessions", pane).catch(() => {});
		await lume.status.set("agent-settings", { tooltip: "Agents, profiles and defaults" }, pane).catch(() => {});
	}
	var syncing = Promise.resolve();
	var syncSoon = null;
	/**
	* Brings the headers in line with the panes that hold an agent now: every one of them
	* has the switch and the settings, in a terminal and in a chat alike, and a pane that
	* holds an agent no more has neither.
	*/
	async function syncHeadersNow() {
		if (headers === null) {
			const kept = await lume.kv.get(HEADERS_KEY).catch(() => null);
			headers ??= new Map((Array.isArray(kept) ? kept : []).filter((pane) => typeof pane === "string").map((pane) => [pane, ""]));
		}
		const before = [...headers.keys()].sort().join(" ");
		const defs = agentsOf(await readConfig());
		const running = await terminalAgents().catch(() => []);
		const want = /* @__PURE__ */ new Map();
		for (const agent of running) {
			const def = defs.find((one) => one.id === agent.agent);
			if (!def) continue;
			let both = def.acp !== null && runsIn(agent.place);
			if (both && agent.place !== void 0) {
				const there = await foundOf(def, agent.place.machine);
				both = there.acp || there.unknown === true;
			}
			want.set(agent.pane, {
				form: "terminal",
				both
			});
		}
		for (const [pane, known] of await paneRecords()) if (known.form === "ui") want.set(pane, {
			form: "ui",
			both: known.agent !== void 0,
			sessions: known.chat !== void 0 && chats.lists(known.chat)
		});
		else if (!want.has(pane)) {
			const def = defs.find((one) => one.id === known.agent);
			if (def) want.set(pane, {
				form: "terminal",
				both: def.acp !== null
			});
		}
		for (const [pane, shown] of want) await showHeader(pane, shown.form, shown.both, shown.sessions === true);
		for (const pane of [...headers.keys()]) {
			if (want.has(pane)) continue;
			headers.delete(pane);
			await lume.status.clear("view", pane).catch(() => {});
			await lume.status.clear("sessions", pane).catch(() => {});
			await lume.status.clear("agent-settings", pane).catch(() => {});
		}
		const after = [...headers.keys()].sort();
		if (after.join(" ") !== before) await lume.kv.set(HEADERS_KEY, after).catch(() => {});
	}
	function syncHeaders() {
		syncing = syncing.then(syncHeadersNow).catch((error) => {
			lume.log.warn(`the panes' headers were not brought up to date: ${messageOf(error)}`);
		});
		return syncing;
	}
	function offerSoon() {
		if (syncSoon !== null) return;
		syncSoon = lume.timers.setTimeout(() => {
			syncSoon = null;
			syncHeaders();
		}, 300);
	}
	/**
	* A chat's view went. Its pane may only be out of sight, where the view is let go of
	* after a while and comes back with the pane: then everything stays as it is. If the
	* pane itself is gone, so is what was known of it.
	*/
	function chatViewGone(pane) {
		lume.timers.setTimeout(() => {
			(async () => {
				const known = (await paneRecords()).get(pane);
				if (known?.form !== "ui") return;
				if ((await lume.views.instances(VIEWS.chat)).some((one) => one.pane === pane)) return;
				try {
					await showPicture(pane, known.agent);
				} catch {
					await setRecord(pane, null);
					await syncHeaders();
				}
			})().catch(() => {});
		}, 600);
	}
	lume.sessions.onEvent((report) => {
		if (!heardAt.has(report.session)) heardAt.set(report.session, report.kind === "state" ? 0 : Date.now());
		if (report.kind === "command_started" || report.kind === "command_finished" || report.kind === "state") {
			if (noteLine(report.session, report.kind, report.details)) offerSoon();
		}
		if (report.kind === "foreground" || report.kind === "state") notePid(report.session, report.kind, report.details);
		if (report.kind === "foreground") {
			const details = report.details;
			if (typeof details?.name === "string" && details.name !== "") {
				if (front.get(report.session) !== details.name && startedAt.get(report.session)?.line !== true) startedAt.set(report.session, {
					at: Date.now(),
					resumes: false,
					line: false
				});
				front.set(report.session, details.name);
			} else front.delete(report.session);
			offerSoon();
		} else if (report.kind === "exit") {
			front.delete(report.session);
			lines.delete(report.session);
			startedAt.delete(report.session);
			heardAt.delete(report.session);
			livePids.delete(report.session);
			onSession.delete(report.session);
			if (report.pane !== void 0) cameAt.delete(report.pane);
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
		if (report.kind === "bell") bells.set(report.session, Date.now());
		if (report.kind === "exit") bells.delete(report.session);
		if (TOLD_ON.has(report.kind)) sessionsChanged();
	});
	(async () => {
		const open = await lume.views.instances(VIEWS.chat).catch(() => []);
		for (const [pane, known] of [...await paneRecords()]) if (known.form === "ui" && !open.some((one) => one.pane === pane)) chatViewGone(pane);
		offerSoon();
	})();
	lume.services.export("list", () => terminalAgents());
	/** The most text a send may hold. */
	var TEXT_MAX = 65536;
	/** How long one ask about a send is held open before it is answered "still waiting". */
	var HOLD_MS = 2e4;
	/** The sends that were asked for, by ticket, until their outcome was read. */
	var sends = /* @__PURE__ */ new Map();
	var nextTicket = 1;
	function newTicket() {
		return `s${Date.now().toString(36)}${nextTicket++}`;
	}
	/** How long a chat that was out of sight is given to have its agent running again. */
	var CHAT_WAKE_MS = 15e3;
	/** How long a session that was started for a message is given to take it. */
	var START_WAIT_MS = 12e4;
	function pause(ms) {
		return new Promise((resolve) => lume.timers.setTimeout(() => resolve(), ms));
	}
	/**
	* A message for an agent that is shown as a chat. The user is asked first, with the
	* agent's name and the start of the text; then it is said in the chat as if typed there.
	*/
	async function sendToChat(pane, chat, agentId, text, permitted = false) {
		const about = chats.about(chat);
		if (about?.busy) throw new lume.LumeError(ERRORS.busy, "The agent in that chat is still working on the last message.", { pane });
		const label = about?.label ?? agentsOf(await readConfig()).find((one) => one.id === agentId)?.label ?? "the agent";
		const ticket = newTicket();
		const outcome = { state: "waiting" };
		sends.set(ticket, outcome);
		(async () => {
			if (!(permitted || await lume.ui.confirm(`Send this to ${label}?`.slice(0, 80), shownText(text), { confirm: "Send" }))) {
				outcome.state = "declined";
				return;
			}
			if (!chats.about(chat)?.ready) {
				await lume.layout.apply({
					type: "focus",
					target: {
						type: "pane",
						pane
					}
				}).catch(() => {});
				const until = Date.now() + CHAT_WAKE_MS;
				while (!chats.about(chat)?.ready && Date.now() < until) await pause(250);
			}
			chats.sendTo(chat, text);
			outcome.state = "sent";
		})().catch((error) => {
			outcome.state = "failed";
			outcome.message = messageOf(error);
		});
		return {
			ticket,
			pane,
			program: agentId ?? "agent"
		};
	}
	/** Every agent session a caller can address, and what a new one or a run can be. */
	async function targets() {
		const current = await readConfig();
		const here = await workspace();
		const defs = agentsOf(current);
		const found = /* @__PURE__ */ new Map();
		await Promise.all(defs.map(async (agent) => found.set(agent.id, await foundOf(agent))));
		const sessions = (await terminalAgents().catch(() => [])).map((one) => ({
			id: one.pane,
			pane: one.pane,
			kind: "terminal",
			...one.agent ? { agent: one.agent } : {},
			label: namedWith(defs.find((agent) => agent.id === one.agent)?.label ?? one.program, one.place),
			title: one.title,
			...one.cwd ? { cwd: one.cwd } : {},
			...one.place ? { place: one.place } : {}
		}));
		const told = /* @__PURE__ */ new Set();
		for (const [pane, known] of await paneRecords()) {
			if (known.form !== "ui" || known.chat === void 0 || known.agent === void 0 || told.has(known.chat)) continue;
			told.add(known.chat);
			const about = chats.about(known.chat);
			const label = about?.label ?? defs.find((agent) => agent.id === known.agent)?.label ?? known.agent;
			const cwd = about?.cwd ?? known.cwd;
			sessions.push({
				id: known.chat,
				pane,
				kind: "chat",
				agent: known.agent,
				label,
				title: about?.title ?? label,
				...cwd ? { cwd } : {},
				busy: about?.busy === true
			});
		}
		return {
			sessions,
			starts: startsOf(current, here.key, (agent) => found.get(agent.id)),
			jobs: jobsOf(current, here.key)
		};
	}
	lume.services.export("targets", () => targets());
	/** An agent's mark for a session of it, where it has one. */
	function markFor(agent) {
		const icon = agent === void 0 ? void 0 : markOf(agent);
		return icon === void 0 ? {} : { icon };
	}
	/** Session reports after which the sessions may stand otherwise. */
	var TOLD_ON = /* @__PURE__ */ new Set([
		"program_status",
		"bell",
		"exit",
		"foreground",
		"title"
	]);
	/** How long changes that come together are gathered before other plugins are told once. */
	var TELL_MS = 100;
	/** When each terminal last rang its bell, by session. */
	var bells = /* @__PURE__ */ new Map();
	/** How agents that say their work only in their terminal's title stand, by session. */
	var titled = new TitleWork();
	/** When the user last had each pane in front of them, by pane. */
	var seen = /* @__PURE__ */ new Map();
	/** The pane with the keyboard, as last told. */
	var focused = null;
	var since = new Since();
	/** What each chat's tools last changed, and its subagents, told while its conversation is let go. */
	var lastWork = new LastWork();
	/** The kind of work each chat another plugin started is for, by its pane, until the chat is shown. */
	var startedFor = /* @__PURE__ */ new Map();
	var toldRevision = 0;
	var toldText = "";
	var telling = null;
	async function agentSessions() {
		const defs = agentsOf(await readConfig());
		const now = Date.now();
		const seenAt = (pane) => pane === focused ? now : seen.get(pane);
		const found = [];
		const terminals = await terminalAgents().catch(() => []);
		titled.keep(terminals.map((one) => one.session));
		for (const one of terminals) {
			const key = `term:${one.session}`;
			const told = terminalState(one.status ?? titled.read(one.session, titleWork(one.agent, one.title), now), bells.get(one.session), seenAt(one.pane));
			const known = (await paneRecords()).get(one.pane);
			const chat = known?.chat === void 0 ? null : chats.about(known.chat);
			const name = known?.name ?? (chat?.named ? chat.title : void 0);
			found.push({
				key,
				pane: one.pane,
				session: one.session,
				kind: "terminal",
				...one.agent ? { agent: one.agent } : {},
				label: namedWith(defs.find((agent) => agent.id === one.agent)?.label ?? one.program, one.place),
				title: name ?? one.title,
				...name !== void 0 ? { named: true } : {},
				...markFor(one.agent),
				state: told.state,
				since: since.of(key, told.state, now, told.since),
				...one.cwd ? { cwd: one.cwd } : {},
				...one.place ? { place: one.place } : {},
				subs: [],
				touched: []
			});
		}
		const shownIn = /* @__PURE__ */ new Map();
		for (const [pane, known] of await paneRecords()) {
			if (known.form !== "ui" || known.chat === void 0) continue;
			if (!shownIn.has(known.chat) || pane === focused) shownIn.set(known.chat, pane);
		}
		for (const [pane, known] of await paneRecords()) {
			if (known.form !== "ui" || known.chat === void 0 || known.agent === void 0 || shownIn.get(known.chat) !== pane) continue;
			const about = chats.about(known.chat);
			const status = chats.status(known.chat);
			const label = about?.label ?? defs.find((agent) => agent.id === known.agent)?.label ?? known.agent;
			const cwd = about?.cwd ?? known.cwd;
			const { turned, ...work } = lastWork.of(known.chat, status?.blocks ?? null);
			const state = status ? chatState(status.phase, status.questions, turned || status.turnEndedAt !== void 0) : turned ? "done" : "idle";
			found.push({
				key: known.chat,
				pane,
				kind: "chat",
				agent: known.agent,
				...status?.provider ? { provider: status.provider } : {},
				label,
				title: about?.title ?? label,
				...about?.named ? { named: true } : {},
				...markFor(known.agent),
				state,
				since: since.of(known.chat, state, now, state === "done" ? status?.turnEndedAt : void 0),
				...cwd ? { cwd } : {},
				...work,
				...known.job ? { job: known.job } : {}
			});
		}
		since.keep(found.map((one) => one.key));
		lastWork.keep(found.map((one) => one.key));
		return found;
	}
	/** Tells other plugins, shortly and once for changes that come together, that the sessions changed. */
	function sessionsChanged() {
		if (telling !== null) return;
		telling = lume.timers.setTimeout(() => {
			telling = null;
			agentSessions().then((now) => {
				const text = JSON.stringify(now);
				if (text === toldText) return;
				toldText = text;
				toldRevision += 1;
				return lume.services.notify("sessions", { revision: toldRevision });
			}).catch((error) => lume.log.warn(`other plugins were not told of the sessions: ${messageOf(error)}`));
		}, TELL_MS);
	}
	lume.services.export("sessions", () => agentSessions());
	lume.panes.onFocus((now) => {
		const at = Date.now();
		if (focused !== null) seen.set(focused, at);
		focused = now?.pane ?? null;
		if (focused !== null) seen.set(focused, at);
		sessionsChanged();
	});
	lume.panes.focused().then((now) => {
		focused = now?.pane ?? null;
	}).catch(() => {});
	lume.services.export("start", async (args) => {
		const asked = record(args);
		const given = asked["text"];
		if (given !== void 0 && given !== null && typeof given !== "string") throw new lume.LumeError("invalid", "What is said in a new session is text.");
		const text = typeof given === "string" ? given : "";
		if (text.length > TEXT_MAX) throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
		const form = asked["form"];
		if (form !== void 0 && form !== null && form !== "chat" && form !== "terminal") throw new lume.LumeError("invalid", "A new session is shown as a chat or in a terminal.");
		const inTerminal = form === "terminal";
		if (inTerminal && text.trim() !== "") throw new lume.LumeError("invalid", "What is said in a new session is said in a chat: a terminal is told nothing.");
		const job = asked["job"];
		const there = askedElsewhere(asked);
		if (there && !runsIn(there)) cannotRunThere("A new agent session", there);
		const place = typeof asked["cwd"] === "string" && asked["cwd"] !== "" ? {
			cwd: asked["cwd"],
			...there ? { machine: there.machine } : {}
		} : await folderForNew();
		const current = await readConfig();
		const here = await workspace();
		const defs = agentsOf(current);
		const found = /* @__PURE__ */ new Map();
		await Promise.all(defs.map(async (agent) => found.set(agent.id, await foundOf(agent, place.machine))));
		const picked = pickStart(current, here.key, (agent) => found.get(agent.id), {
			...typeof asked["profile"] === "string" ? { profile: asked["profile"] } : {},
			...typeof asked["agent"] === "string" ? { agent: asked["agent"] } : {},
			...job === "review" || job === "commit" || job === "pr" || job === "sessions" ? { job } : {},
			...inTerminal ? { form: "terminal" } : {}
		});
		const cwd = place.cwd;
		if (inTerminal) return { pane: await openTerminal(picked.agent, cwd, {
			profile: picked.profile,
			...place.machine ? { machine: place.machine } : {}
		}) };
		const ticket = newTicket();
		const saying = text.trim() !== "";
		const outcome = { state: saying ? "waiting" : "sent" };
		sends.set(ticket, outcome);
		if (saying) {
			chats.expect(ticket, text, (sent, message) => {
				if (outcome.state !== "waiting") return;
				outcome.state = sent ? "sent" : "failed";
				if (!sent && message !== void 0) outcome.message = message;
			});
			lume.timers.setTimeout(() => {
				if (outcome.state !== "waiting") return;
				chats.forget(ticket);
				outcome.state = "failed";
				outcome.message = `${picked.agent.label} was not ready to take the message in time. It is not sent; the chat is open.`;
			}, START_WAIT_MS);
		}
		const state = {
			agent: picked.agent.id,
			...picked.profile ? { profile: picked.profile.id } : {},
			cwd,
			...place.machine ? { machine: place.machine } : {},
			...saying ? { kick: ticket } : {}
		};
		let opened;
		try {
			opened = await lume.ui.openView(VIEWS.chat, {
				state,
				place: "tab",
				title: picked.agent.label
			});
		} catch (error) {
			chats.forget(ticket);
			sends.delete(ticket);
			throw error;
		}
		showPicture(opened.pane, picked.agent.id).catch(() => {});
		if (typeof job === "string" && job !== "sessions") startedFor.set(opened.pane, job);
		return {
			ticket,
			pane: opened.pane
		};
	});
	/** What a pane's tab is called: the name the user gave its chat's session, or the agent's. */
	function tabName(chat, label) {
		const about = chat === void 0 ? null : chats.about(chat);
		return about?.named && about.title ? about.title : label;
	}
	/** The longest name the user gives a session. */
	var NAME_MAX = 120;
	/**
	* Names an agent session, by its key, or takes the name away (`title` null or empty) for
	* the agent's own. The pane's tab is named with it. A chat's agent that keeps titles is
	* given it too, and lists the session by it: `agent` in the answer says whether it was.
	*/
	lume.services.export("rename", async (args) => {
		const asked = record(args);
		const key = asked["key"];
		const given = asked["title"];
		if (typeof key !== "string" || key === "") throw new lume.LumeError("invalid", "A session is named by its key.");
		if (given !== void 0 && given !== null && typeof given !== "string") throw new lume.LumeError("invalid", "A session's name is text.");
		const trimmed = typeof given === "string" ? given.trim() : "";
		if (trimmed.length > NAME_MAX) throw new lume.LumeError("too_large", `A session's name is at most ${NAME_MAX} characters.`);
		const title = trimmed === "" ? null : trimmed;
		const found = (await agentSessions()).find((one) => one.key === key);
		if (!found) throw new lume.LumeError(ERRORS.noSession, "There is no such agent session.");
		let agent = false;
		if (found.kind === "chat") agent = await chats.rename(found.key, title);
		else {
			const known = (await paneRecords()).get(found.pane);
			const { name: _old, ...rest } = known ?? { form: "terminal" };
			await setRecord(found.pane, title === null ? rest : {
				...rest,
				name: title
			});
			if (known?.chat !== void 0 && chats.about(known.chat) !== null) agent = await chats.rename(known.chat, title).catch(() => false);
		}
		const label = agentsOf(await readConfig()).find((one) => one.id === found.agent)?.label;
		await lume.layout.apply({
			type: "pane_rename",
			pane: found.pane,
			title: title ?? label ?? null
		}).catch(() => {});
		sessionsChanged();
		return {
			title: title ?? "",
			agent
		};
	});
	lume.services.export("starts", async (args) => {
		const asked = record(args);
		const there = askedElsewhere(asked);
		if (there && !runsIn(there)) return { starts: [] };
		const cwd = typeof asked["cwd"] === "string" && asked["cwd"] !== "" ? asked["cwd"] : void 0;
		const named = typeof asked["workspace"] === "string" && asked["workspace"] !== "" ? asked["workspace"] : void 0;
		const here = cwd !== void 0 || named !== void 0 ? null : await workspace();
		const key = here?.key ?? workspaceKey({
			name: named ?? "",
			root: cwd ?? null
		});
		const machine = here ? here.machine : there?.machine;
		const current = await readConfig();
		const defs = agentsOf(current).filter((agent) => enabled(current, key, agent.id));
		const found = /* @__PURE__ */ new Map();
		await Promise.all(defs.map(async (agent) => found.set(agent.id, await foundOf(agent, machine))));
		return { starts: choicesOf(current, key, (agent) => found.get(agent.id)).map((choice) => {
			const icon = markOf(choice.agent);
			return icon === void 0 ? choice : {
				...choice,
				icon
			};
		}) };
	});
	/**
	* What the agent of a chat said last, by the chat's key: the text of its latest turn, how
	* the chat stands, and when that turn ended (milliseconds since 1970), if it has.
	*/
	lume.services.export("reply", async (args) => {
		const key = record(args)["key"];
		if (typeof key !== "string" || key === "") throw new lume.LumeError("invalid", "`key` names a chat.");
		const listed = (await agentSessions()).find((one) => one.key === key && one.kind === "chat");
		if (!listed) throw new lume.LumeError("not_found", "There is no such chat open.");
		const status = chats.status(key);
		return {
			state: listed.state,
			text: lastWork.reply(key, status?.blocks ?? null),
			...status?.turnEndedAt !== void 0 ? { at: status.turnEndedAt } : status === null && (listed.state === "done" || listed.state === "idle") ? { at: listed.since } : {}
		};
	});
	lume.services.export("run", async (args) => {
		const asked = record(args);
		const there = askedElsewhere(asked);
		if (there && !runsIn(there)) cannotRunThere("The agent", there);
		const job = asked["job"];
		return await runs.start({
			prompt: typeof asked["prompt"] === "string" ? asked["prompt"] : "",
			...typeof asked["profile"] === "string" ? { profile: asked["profile"] } : {},
			...job === "review" || job === "commit" || job === "pr" || job === "sessions" ? { job } : {},
			...typeof asked["cwd"] === "string" ? { cwd: asked["cwd"] } : {},
			...there ? { machine: there.machine } : {},
			allow: asked["allow"] === "profile" ? "profile" : "deny"
		});
	});
	lume.services.export("result", async (args) => {
		const asked = record(args);
		const ticket = asked["ticket"];
		if (typeof ticket !== "string") throw new lume.LumeError("invalid", "A run is asked about by its ticket.");
		return await runs.step(ticket, typeof asked["after"] === "number" ? asked["after"] : 0, asked["cancel"] === true);
	});
	lume.commands.register("cli-run", async (args) => await runVerb(runs, args));
	lume.commands.register("cli-list", async (args) => {
		if (record(args)["next"] !== void 0) return { code: 0 };
		const current = await readConfig();
		const here = await workspace();
		const defs = agentsOf(current);
		const states = /* @__PURE__ */ new Map();
		await Promise.all(defs.map(async (agent) => {
			states.set(agent.id, enabled(current, here.key, agent.id) ? agentState(await foundOf(agent)) : "off");
		}));
		return {
			out: listLines([...current.profiles.map((profile) => ({
				kind: "profile",
				id: profile.id,
				agent: profile.agent,
				name: profile.name,
				state: states.get(profile.agent) ?? "missing"
			})), ...defs.map((agent) => ({
				kind: "agent",
				id: agent.id,
				name: agent.label,
				state: states.get(agent.id) ?? "missing"
			}))]),
			code: 0
		};
	});
	var PERMITS_KEY = "permits";
	/** How long a permit lasts when its asker names no time, and the longest, in minutes. */
	var PERMIT_MINUTES = 120;
	var PERMIT_MINUTES_MAX = 480;
	/** How long after a paste its Enter is typed: some agents miss one that comes with it. */
	var ENTER_AFTER_MS = 150;
	/** The permits in force. They are kept, so that they outlast this code being stopped. */
	var permits = null;
	async function knownPermits() {
		if (permits === null) {
			const kept = await lume.kv.get(PERMITS_KEY).catch(() => null);
			permits = new Map(Object.entries(kept ?? {}));
		}
		const now = Date.now();
		for (const [token, permit] of [...permits]) if (permit.until <= now) permits.delete(token);
		return permits;
	}
	async function keepPermits() {
		await lume.kv.set(PERMITS_KEY, Object.fromEntries(await knownPermits()));
	}
	function newPermit() {
		const part = () => Math.floor(Math.random() * 4294967295).toString(36);
		return `permit-${Date.now().toString(36)}-${part()}${part()}${part()}`;
	}
	lume.services.export("permit", async (args) => {
		const asked = args;
		const wanted = Array.isArray(asked?.panes) ? [...new Set(asked.panes.filter((one) => typeof one === "string"))] : [];
		if (wanted.length === 0) throw new lume.LumeError("invalid", "A permit names the panes it is for.");
		const reason = typeof asked?.reason === "string" ? asked.reason.slice(0, 300) : "";
		const minutes = Math.min(PERMIT_MINUTES_MAX, Math.max(1, typeof asked?.minutes === "number" ? Math.floor(asked.minutes) : PERMIT_MINUTES));
		const records = await paneRecords();
		const terminals = await terminalAgents();
		const typed = [];
		const told = [];
		for (const pane of wanted) {
			const shown = records.get(pane);
			if (shown?.form === "ui" && shown.chat !== void 0) told.push(chats.about(shown.chat)?.title ?? shown.agent ?? pane);
			else if (terminals.some((one) => one.pane === pane)) typed.push(pane);
			else throw new lume.LumeError(ERRORS.notRunning, "No coding agent is running in that pane.", { pane });
		}
		let grant = null;
		if (typed.length > 0) {
			grant = await lume.panes.grant(typed, {
				...reason ? { reason } : {},
				minutes
			});
			if (grant === null) return { permit: null };
		}
		if (told.length > 0) {
			if (!await lume.ui.confirm("Send to these chats without asking?", `${reason ? `${reason}\n\n` : ""}For the next ${minutes} minutes, messages are sent to: ${told.join(", ")}. You are not shown them first.`.slice(0, 1e3), { confirm: "Allow" })) {
				if (grant !== null) await lume.panes.revoke(grant).catch(() => {});
				return { permit: null };
			}
		}
		const token = newPermit();
		(await knownPermits()).set(token, {
			panes: wanted,
			until: Date.now() + minutes * 6e4,
			...grant !== null ? { grant } : {}
		});
		await keepPermits();
		return {
			permit: token,
			minutes
		};
	});
	lume.services.export("permit.end", async (args) => {
		const token = args?.permit;
		if (typeof token !== "string") return null;
		const known = await knownPermits();
		const permit = known.get(token);
		if (!permit) return null;
		known.delete(token);
		if (permit.grant !== void 0) await lume.panes.revoke(permit.grant).catch(() => {});
		await keepPermits();
		return null;
	});
	/**
	* The permit a send names, if it covers the pane and the agent there is ready for a
	* message: one at work would have it typed over what it is doing, and one that waits on
	* the user would take it for their answer.
	*/
	async function permitFor(token, pane) {
		const permit = (await knownPermits()).get(token);
		if (!permit || !permit.panes.includes(pane)) throw new lume.LumeError("denied", "The permit has ended, or is not for that pane.", { pane });
		const state = (await agentSessions()).find((one) => one.pane === pane)?.state;
		if (state === "work") throw new lume.LumeError(ERRORS.busy, "The agent there is still working.", { pane });
		if (state === "wait") throw new lume.LumeError(ERRORS.blocked, "The agent there waits for your answer.", { pane });
		return permit;
	}
	lume.services.export("send", async (args) => {
		const asked = args;
		const pane = asked?.pane;
		const text = asked?.text;
		if (typeof pane !== "string" || typeof text !== "string" || text.trim() === "") throw new lume.LumeError("invalid", "A send names a pane and has some text.");
		if (text.length > TEXT_MAX) throw new lume.LumeError("too_large", "That is more text than is sent to an agent at once.");
		const permit = typeof asked?.permit === "string" ? await permitFor(asked.permit, pane) : null;
		const shown = (await paneRecords()).get(pane);
		if (shown?.form === "ui" && shown.chat !== void 0) return sendToChat(pane, shown.chat, shown.agent, text, permit !== null);
		const agent = (await terminalAgents()).find((one) => one.pane === pane);
		if (!agent) throw new lume.LumeError(ERRORS.notRunning, "No coding agent is running in that pane.", { pane });
		const ticket = newTicket();
		const outcome = { state: "waiting" };
		sends.set(ticket, outcome);
		const pasted = `\x1b[200~${text.replace(/\x1b/g, "")}\x1b[201~`;
		const grant = permit?.grant;
		(grant === void 0 ? lume.panes.write(pane, `${pasted}\r`) : lume.panes.write(pane, pasted, { grant }).then(() => pause(ENTER_AFTER_MS)).then(() => lume.panes.write(pane, "\r", { grant }))).then(() => {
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
	/** A folder of this machine to work in, for a terminal here that did not say its own. */
	async function folderHere() {
		const place = await folderForNew();
		if (place.machine) fail(ERRORS.noFolder, "The terminal has not said which folder it is in.");
		return place.cwd;
	}
	/** The folder a new session works in, and the distribution of WSL it is in, where it is one. */
	async function folderForNew() {
		const here = await workspace();
		if (here.root) return {
			cwd: here.root,
			...here.machine ? { machine: here.machine } : {}
		};
		const folder = await someFolder();
		if (!folder) fail(ERRORS.noFolder, "There is no folder to work in: set the workspace's folder, or open a terminal in the project first.");
		return { cwd: folder };
	}
	/**
	* Opens a terminal that runs an agent's own program, in a pane's place or in a tab, started
	* as a profile says where one is given. The pane is called by the agent's name and
	* known by its picture, and what of the profile the program was not given is said.
	*/
	async function openTerminal(agent, cwd, with_) {
		const profile = with_.profile ?? null;
		const machine = with_.machine;
		const fresh = with_.session === void 0 ? freshSession(agent) : void 0;
		const launch = terminalLaunch(agent, profile, with_.session, machine === void 0 && onWindows(cwd), fresh);
		const session = with_.session ?? fresh;
		const spawn = () => lume.sessions.spawn(void 0, {
			program: agent.tui.program,
			args: launch.args,
			cwd,
			...Object.keys(launch.env).length > 0 ? { env: launch.env } : {},
			...with_.instead === void 0 ? { place: "tab" } : {
				place: "instead",
				pane: with_.instead
			},
			...machine === void 0 ? {} : { machine }
		});
		let opened;
		try {
			try {
				opened = await spawn();
			} catch (error) {
				if (machine === void 0 || !notAllowedThere(error)) throw error;
				if (!await allowOn(machine)) fail(ERRORS.notAllowed, `${agent.label} was not allowed to run there.`);
				opened = await spawn();
			}
		} catch (error) {
			const code = codeOf(error);
			if (code === "not_found") fail(ERRORS.notInstalled, `\`${agent.tui.program}\` was not found ${machine === void 0 ? "on this machine" : "there"}.`);
			if (code === "denied") fail(ERRORS.notAllowed, `Lume has not been allowed to run \`${agent.tui.program}\` for this plugin. Allow it in the plugin's settings view.`);
			throw error;
		}
		await setRecord(opened.pane, {
			form: "terminal",
			agent: agent.id,
			cwd,
			...profile ? { profile: profile.id } : {},
			...with_.chat ? { chat: with_.chat } : {},
			...session ? { session } : {},
			...typeof opened.session === "string" ? { term: opened.session } : {},
			...machine === void 0 ? {} : { machine }
		});
		cameAt.set(opened.pane, Date.now());
		await showHeader(opened.pane, "terminal", agent.acp !== null);
		lume.layout.apply({
			type: "pane_rename",
			pane: opened.pane,
			title: tabName(with_.chat, agent.label)
		}).catch(() => {});
		showPicture(opened.pane, agent.id).catch(() => {});
		const note = profile ? skippedNote(profile, launch.skipped) : void 0;
		if (note !== void 0) lume.ui.toast(note, "warning").catch(() => {});
		return opened.pane;
	}
	async function openChat(state, title) {
		await lume.ui.openView(VIEWS.chat, {
			state,
			place: "tab",
			title
		});
	}
	/**
	* Opens a new session: with an agent or a profile that was asked for, or else with what
	* new sessions use here, in the form that was asked for or that those say.
	*/
	async function newSession(agentId, profileId, view) {
		const current = await readConfig();
		const here = await workspace();
		const defs = agentsOf(current).filter((agent) => enabled(current, here.key, agent.id));
		const fallback = await fallbackView();
		let picked = resolve(current, here.key, fallback);
		if (agentId === void 0 && profileId === void 0 && !picked.profile && !defaultsFor(current, here.key).agent) {
			const found = await Promise.all(defs.map((agent) => foundOf(agent)));
			const usable = (agent) => {
				const at = defs.findIndex((one) => one.id === agent.id);
				return at >= 0 && Boolean(found[at]?.acp || found[at]?.tui);
			};
			picked = resolve(current, here.key, fallback, "sessions", usable);
		}
		const profile = profileId !== void 0 ? current.profiles.find((one) => one.id === profileId) ?? null : agentId === void 0 ? picked.profile : null;
		if (profileId !== void 0 && profile === null) fail(ERRORS.noProfile, `There is no profile called ${profileId}.`);
		const wanted = profile?.agent ?? agentId ?? picked.agent?.id;
		const agent = defs.find((one) => one.id === wanted) ?? null;
		if (profile !== null && agent === null) fail(ERRORS.noProfile, `The agent of the profile ${profile.name} is turned off or is not there.`);
		const shown = view ?? profile?.view ?? picked.view;
		if (agent === null) {
			await openChat({}, "Agent");
			return;
		}
		const place = await folderForNew();
		const there = shown === "ui" ? await foundOf(agent, place.machine) : null;
		if (shown === "terminal" || there !== null && there.tui && !there.acp && !there.unknown) {
			await openTerminal(agent, place.cwd, {
				profile,
				...place.machine ? { machine: place.machine } : {}
			});
			return;
		}
		await openChat({
			agent: agent.id,
			...profile ? { profile: profile.id } : {}
		}, agent.label);
	}
	/** Whether a failure is that the user has yet to let the plugin run its programs on a machine. */
	function notAllowedThere(error) {
		return error instanceof lume.LumeError && error.code === "machine_not_allowed";
	}
	/** Asks the user to let the plugin run the agents' programs on a machine, as they asked for something there. */
	async function allowOn(machine) {
		const allowed = await lume.machines.allow(machine, "to run your coding agents there");
		if (allowed) lookAgainOn(machine);
		return allowed;
	}
	/** Where the session in a pane is, if that is another machine. */
	async function placeOfPane(pane) {
		return elsewhereOf((await lume.sessions.list().catch(() => [])).find((one) => one.pane === pane && !one.exited)?.place);
	}
	/**
	* A terminal that runs an agent becomes that agent's chat, where the terminal was. One
	* in a distribution of WSL has its chat's agent run there, in the same folder; one over
	* SSH or on a Rex server cannot become a chat.
	*/
	async function toUi(pane) {
		const current = await readConfig();
		const before = (await paneRecords()).get(pane);
		const known = before?.form === "terminal" ? before : void 0;
		const running = (await terminalAgents()).find((one) => one.pane === pane);
		const defs = agentsOf(current);
		const agent = defs.find((one) => one.id === known?.agent) ?? defs.find((one) => running && plain(one.tui.program) === running.program);
		if (!agent) fail(ERRORS.notRunning, "No coding agent that the plugin knows is running in that pane.");
		const there = running?.place ?? await placeOfPane(pane);
		if (there && !runsIn(there)) cannotRunThere(`${agent.label} as a chat`, there);
		if (!agent.acp) fail(ERRORS.notInstalled, `${agent.label} has no program set that the chat can talk to. Set one in the plugin's settings view.`);
		if (there) {
			let found = await foundOf(agent, there.machine);
			if (!found.acp && found.unknown) {
				if (!await allowOn(there.machine)) return;
				found = await foundOf(agent, there.machine);
			}
			if (!found.acp) fail(ERRORS.notInstalled, `\`${agent.acp.program}\`, which the chat talks to, was not found on ${there.label}.`);
		}
		const folder = there ? there.folder ?? (known?.machine === there.machine ? known.cwd : void 0) : void 0;
		if (there && folder === void 0) fail(ERRORS.noFolder, `The terminal on ${there.label} has not said which folder it is in.`);
		const cwd = folder ?? running?.cwd ?? known?.cwd ?? await folderHere();
		const session = (running ? onSession.get(running.session) : void 0) ?? known?.session;
		const began = session === void 0 && running ? await agentBegan(running) : void 0;
		if (!await lume.ui.confirm(`Show ${agent.label} as a chat?`, session || canResume(agent) ? "The agent's program in this terminal is ended, and the chat goes on with its conversation where the agent can hand it over." : "The agent's program in this terminal is ended. This agent cannot hand its conversation over, so the chat starts a new one.", { confirm: "Show as chat" })) return;
		const chat = (session ? chats.followerOf(agent.id, session) : void 0) ?? known?.chat;
		const state = {
			...chat ? { chat } : {},
			agent: agent.id,
			...known?.profile ? { profile: known.profile } : {},
			cwd,
			...session ? { session } : {},
			...there ? { machine: there.machine } : {},
			fromTerminal: true,
			...began !== void 0 ? { terminalStarted: began } : {}
		};
		const made = record(record(await lume.layout.apply({
			type: "replace",
			pane,
			content: {
				type: "plugin_view",
				plugin: lume.self.id,
				view: VIEWS.chat,
				state
			}
		}))["created"])["pane"];
		if (typeof made !== "string") fail("failed", "The chat's pane was not made.");
		await setRecord(pane, null);
		await setRecord(made, {
			form: "ui",
			agent: agent.id,
			cwd,
			...chat ? { chat } : {},
			...known?.profile ? { profile: known.profile } : {},
			...there ? { machine: there.machine } : {}
		});
		await showHeader(made, "ui", true);
		await lume.layout.apply({
			type: "pane_rename",
			pane: made,
			title: tabName(chat, agent.label)
		}).catch(() => {});
		await showPicture(made, agent.id).catch(() => {});
		offerSoon();
	}
	/**
	* When the agent in a terminal started, where that was seen: what its shell said it
	* started, or the terminal itself where the agent is its program. Nothing where it is
	* not known, or where the command line went on with an earlier conversation.
	*/
	async function agentBegan(running) {
		const started = startedAt.get(running.session);
		if (started) return started.resumes ? void 0 : started.at;
		const entry = (await lume.sessions.list().catch(() => [])).find((one) => one.session === running.session);
		const heard = heardAt.get(running.session);
		if (entry && plain(entry.program) === running.program && heard !== void 0 && heard > 0) return heard;
	}
	/** Brings a pane to the front, in whichever tab it is. */
	async function goToPane(pane) {
		await lume.layout.apply({
			type: "focus",
			target: {
				type: "pane",
				pane
			}
		});
	}
	/**
	* A chat becomes the agent's own terminal, where the chat was. A chat that follows a
	* terminal's session, or whose session a terminal has, goes to that terminal instead:
	* the session is not opened a second time. The chat's other views follow the session in
	* the new terminal.
	*/
	async function toTerminal(instance, pane) {
		if (pane === void 0) fail("invalid", "Only a chat in a pane can become a terminal.");
		const followed = chats.followed(instance);
		if (followed !== void 0) {
			await goToPane(followed);
			return;
		}
		const chat = chats.of(instance);
		if (chat.agent && chat.session) {
			const other = (await terminalHolds(chat.agent.id)).find((one) => one.session === chat.session);
			if (other) {
				await goToPane(other.pane);
				return;
			}
		}
		const released = await chats.release(instance);
		let made;
		try {
			made = await openTerminal(released.agent, released.cwd, {
				profile: released.profile,
				chat: released.chat,
				instead: pane,
				...released.session ? { session: released.session } : {},
				...released.machine ? { machine: released.machine } : {}
			});
		} catch (error) {
			await chats.restart(instance, false).catch(() => {});
			throw error;
		}
		await setRecord(pane, null);
		const session = released.session ?? (await paneRecords()).get(made)?.session;
		chats.followTerminal(released.chat, session, made, released.agent.label, instance);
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
			detail: [
				"Profile",
				defs.find((agent) => agent.id === profile.agent)?.label ?? profile.agent,
				profile.model ?? ""
			].filter((part) => part !== "").join(" · ").slice(0, 200)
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
			title: "Coding agents"
		});
		return null;
	});
	/**
	* A chat is in a pane: the pane is known for it, with the agent's name and picture, and
	* has the switch and the settings in its header.
	*/
	async function chatShown(instance, pane) {
		if (pane === void 0) return;
		const chat = chats.of(instance);
		const before = (await paneRecords()).get(pane);
		const job = before?.job ?? startedFor.get(pane);
		startedFor.delete(pane);
		await setRecord(pane, {
			form: "ui",
			chat: chat.id,
			...job ? { job } : {},
			...chat.agent ? { agent: chat.agent.id } : {},
			...chat.profile ? { profile: chat.profile.id } : {},
			...chat.cwd ? { cwd: chat.cwd } : {}
		});
		await showHeader(pane, "ui", chat.agent !== null, chats.lists(chat.id));
		if (chat.agent && before?.agent !== chat.agent.id) lume.layout.apply({
			type: "pane_rename",
			pane,
			title: chat.agent.label
		}).catch(() => {});
		showPicture(pane, chat.agent?.id).catch(() => {});
	}
	lume.views.onClose((view) => {
		if (view.view !== VIEWS.chat) return;
		chats.closed(view.instance);
		if (view.pane !== void 0) chatViewGone(view.pane);
	});
	lume.views.handle(CALLS.open, async (args, from) => {
		const snapshot = await chats.open(record(args), from.instance);
		await chatShown(from.instance, from.pane).catch(() => {});
		return snapshot;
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
	lume.commands.register("sessions", async (args) => {
		const instance = await chatIn(args);
		const pane = paneArg(args);
		if (pane !== void 0) await goToPane(pane).catch(() => {});
		await lume.views.post(instance, EVENTS.sessions, {});
		return null;
	});
	lume.views.handle(CALLS.sessions, async (args, from) => {
		const asked = record(args);
		const scope = asked["scope"] === "all" ? "all" : "folder";
		const cursor = typeof asked["cursor"] === "string" && asked["cursor"].length <= 4096 ? asked["cursor"] : void 0;
		return await chats.sessions(from.instance, scope, cursor);
	});
	lume.views.handle(CALLS.openPast, async (args, from) => {
		const asked = record(args);
		const session = asked["session"];
		const cwd = asked["cwd"];
		const how = asked["how"] === "share" ? "share" : asked["how"] === "follow" ? "follow" : "load";
		if (typeof session !== "string" || typeof cwd !== "string") fail("invalid", "A session and its folder are needed.");
		return await chats.openPast(from.instance, session, cwd, how, asked["stop"] === true);
	});
	lume.views.handle(CALLS.goTo, async (args) => {
		const pane = paneArg(args);
		if (pane === void 0) fail("invalid", "A pane is needed.");
		await goToPane(pane);
		return null;
	});
	/** How long a terminal that was closed for its session to be taken over is waited for. */
	var TAKE_OVER_MS = 6e3;
	lume.views.handle(CALLS.takeOver, async (_args, from) => {
		const pane = chats.followed(from.instance);
		if (pane === void 0) {
			await chats.continueHere(from.instance, true);
			return null;
		}
		const chat = chats.of(from.instance);
		if (!await lume.ui.confirm("Take the session over?", "The agent's terminal is closed, ending what it is doing, and the chat goes on with the session.", {
			confirm: "Take over",
			danger: true
		})) return null;
		await lume.layout.apply({
			type: "close",
			pane
		});
		const until = Date.now() + TAKE_OVER_MS;
		while (Date.now() < until) {
			if (!(chat.agent ? (await terminalHolds(chat.agent.id)).some((one) => one.pane === pane) : false)) break;
			await pause(200);
		}
		await chats.continueHere(from.instance, true);
		return null;
	});
	lume.views.handle(CALLS.continueHere, async (_args, from) => {
		await chats.continueHere(from.instance, false);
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
				...from.pane === void 0 ? {} : { pane: from.pane },
				...terminal.machine === void 0 ? {} : { machine: terminal.machine }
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
		await chatShown(from.instance, from.pane).catch(() => {});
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
	lume.views.handle(CALLS.autoWarned, async () => {
		await lume.kv.set(AUTO_WARNED_KEY, true);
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
			title: "Coding agents"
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
	/** Tells the settings view how things stand now, if it is open. */
	async function postSettings() {
		if ((await lume.views.instances(VIEWS.settings).catch(() => [])).length === 0) return;
		const snapshot = await settingsSnapshot();
		await lume.views.post(VIEWS.settings, EVENTS.settings, snapshot).catch(() => {});
	}
	async function settingsChanged() {
		await postSettings();
		await chats.choicesChanged();
		offerSoon();
	}
	lume.views.handle(CALLS.settingsSet, async (args) => {
		const next = withoutFile(cleanConfig(record(args)["config"]), await storedConfig(), (await fromFile()).jobs);
		stored = next;
		merged = null;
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
		looked.delete(`|${program}`);
		if (granted) await settingsChanged();
		return granted;
	});
	/** Asks the user, on their press, to let the plugin run the agents' programs in a distribution. */
	lume.views.handle(CALLS.allowOn, async (args) => {
		const machine = record(args)["machine"];
		if (typeof machine !== "string" || !machine.startsWith("wsl:")) fail("invalid", "A distribution is named by its machine's id.");
		const allowed = await allowOn(machine);
		if (allowed) await settingsChanged();
		return allowed;
	});
	lume.settings.onChange(() => {
		merged = null;
		settingsChanged();
	});
	lume.workspace.onChange(() => {
		files = null;
		settingsChanged();
	});
})();

//# sourceMappingURL=host.js.map