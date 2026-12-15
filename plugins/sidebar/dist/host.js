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
		/**
		* A press on a workspace's "+": a terminal is opened at once, unless an agent could open
		* there too. Then nothing is opened, and the answer is what the "+" offers.
		*/
		add: "add",
		pin: "pin",
		/** An agent session named by the user, or given its agent's name again. */
		renameSession: "rename-session",
		openUrl: "open-url",
		reviewSession: "review-session",
		openFinding: "open-finding",
		/** A server that is not reached, reached again. */
		connectHost: "connect-host",
		/** Git let run on a machine: by allowing it there, or by signing in. */
		unblockGit: "unblock-git",
		/** The settings page: the settings as they are, and one of them set. */
		settings: "settings",
		setSetting: "set-setting",
		/** A workspace's menu: renamed, given a colour, closed, deleted. */
		renameWorkspace: "rename-workspace",
		spaceColour: "space-colour",
		closeWorkspace: "close-workspace",
		deleteWorkspace: "delete-workspace"
	};
	/** The events the plugin's code sends its view. */
	var EVENTS = {
		snapshot: "snapshot",
		problem: "problem",
		settings: "settings"
	};
	/** The plugin's views, by the names the manifest gives them. */
	var VIEWS = {
		sidebar: "sidebar",
		settings: "settings"
	};
	var FLAG_KEYS = [
		"branch",
		"git",
		"pr",
		"time",
		"subs",
		"quiet"
	];
	/** The add-on git is asked of, and its services and event. */
	var GIT = {
		plugin: "addons.git-review",
		status: "status",
		pull: "pull",
		reviewState: "review.state",
		reviewOpen: "review.open",
		reviewers: "reviewers",
		unblock: "machine.unblock",
		/** The event that says how the review stands changed. */
		review: "review"
	};
	/** How often git is asked while the sidebar is open, and while it is not. */
	var GIT_OPEN_MS = 2e3;
	var GIT_HIDDEN_MS = 1e4;
	/** The add-on the agents are asked of, and its service and event. */
	var AGENTS = {
		plugin: "addons.coding-agents",
		sessions: "sessions",
		start: "start",
		starts: "starts",
		rename: "rename"
	};
	/** The most of an agent's mark that is drawn: a mark is a small drawing. */
	var ICON_MAX = 32768;
	/**
	* An agent's mark as Coding agents gave it, where it is one that is drawn: SVG text of a
	* small size. A mark is only ever drawn as a picture, never put into the page as markup.
	*/
	function markOf(value) {
		return typeof value === "string" && value.length <= ICON_MAX && /^<svg[\s>]/.test(value) ? value : void 0;
	}
	var DEFAULT_SETTINGS = {
		position: "left",
		layout: "tabs",
		detail: "balanced",
		density: "comfortable",
		overrides: {},
		terminals: false
	};
	/** The settings the configuration holds, by their keys there. */
	var SETTING_KEYS = [
		"position",
		"layout",
		"detail",
		"density",
		"overrides",
		"terminals"
	];
	/** The order the states are listed in: what needs the user first. */
	var STATES = [
		"wait",
		"work",
		"done",
		"idle"
	];
	/** The theme's colours a workspace's letter can be given, by name, in the order of a rainbow. */
	var COLOURS = [
		"red",
		"orange",
		"yellow",
		"green",
		"blue",
		"purple"
	];
	function isThemeColour(value) {
		return typeof value === "string" && COLOURS.includes(value);
	}
	/** Whether it is a colour a workspace can be given; an own colour is `#rrggbb` in small letters. */
	function isColour(value) {
		return isThemeColour(value) || typeof value === "string" && /^#[0-9a-f]{6}$/.test(value);
	}
	/** A reviewer as a row says it. */
	function reviewerItem(reviewer) {
		const { tile, kindLabel } = tileOf({
			agent: reviewer.agent,
			label: reviewer.label
		});
		return {
			key: reviewer.id,
			title: reviewer.title,
			tile,
			kindLabel,
			state: reviewer.state,
			findings: reviewer.findings,
			...reviewer.first === void 0 ? {} : { first: reviewer.first },
			pane: reviewer.pane
		};
	}
	/** What a press on a blocked repository's lock can do, from why git can't run there. */
	function blockedOf(blocked) {
		const fix = blocked.code === "git.not-allowed" ? "allow" : blocked.code === "git.sign-in" ? "sign-in" : void 0;
		return {
			label: blocked.label,
			...fix === void 0 || blocked.machine === void 0 ? {} : {
				machine: blocked.machine,
				fix
			}
		};
	}
	/** A path as it is compared: forward slashes, no slash at its end, and a drive's case let go. */
	function samePath(path) {
		const slashed = path.replace(/\\/g, "/");
		const tidy = slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
		return /^[a-z]:/i.test(tidy) ? tidy.toLowerCase() : tidy;
	}
	/** Whether a folder is a folder, or one inside it. */
	function inside(folder, parent) {
		const a = samePath(folder);
		const b = samePath(parent);
		return a === b || a.startsWith(b.endsWith("/") ? b : `${b}/`);
	}
	/** What tells a folder of one machine from the same path on another. */
	function placeKey(place) {
		return `${place.machine ?? ""}\n${samePath(place.root)}`;
	}
	/** A pull request's key: the repository's and the branch's. */
	function pullKey(place, branch) {
		return `${placeKey(place)}\n${branch}`;
	}
	/** The folder of a server's shown session: where the first of its terminals that says one is. */
	function serverPlace(sessions) {
		for (const session of sessions) {
			if (session.exited || session.workspace !== void 0) continue;
			const machine = session.place?.machine;
			const folder = session.place?.folder;
			if (machine !== void 0 && machine !== "" && folder !== void 0 && folder !== "") return {
				machine,
				root: folder
			};
		}
	}
	/** The folders git is to be asked about: each open workspace's, and a server's shown session's, once. */
	function placesOf(told) {
		const found = /* @__PURE__ */ new Map();
		for (const workspace of told.workspaces) {
			const place = workspacePlace(workspace);
			if (place !== void 0 && (workspace.open || workspace.holds)) found.set(placeKey(place), place);
		}
		const there = told.hosts.some((host) => host.kind === "rex" && host.sessions?.some((one) => one.shown)) ? serverPlace(told.sessions) : void 0;
		if (there !== void 0) found.set(placeKey(there), there);
		return [...found.values()];
	}
	/** A workspace's folder, on the machine its terminals start on. */
	function workspacePlace(workspace) {
		if (typeof workspace.root !== "string" || workspace.root === "") return void 0;
		const machine = typeof workspace.host === "string" && workspace.host !== "" ? workspace.host : void 0;
		return machine === void 0 ? { root: workspace.root } : {
			machine,
			root: workspace.root
		};
	}
	/** The branches whose pull requests are to be asked for: each repository's own and its worktrees'. */
	function pullsOf(repos) {
		const found = /* @__PURE__ */ new Map();
		for (const repo of repos) {
			if (repo.blocked !== void 0) continue;
			const at = repoPlace(repo.place, repo.root);
			for (const branch of [repo.branch, ...repo.worktrees.map((tree) => tree.branch)]) {
				if (branch === null || branch === "") continue;
				found.set(pullKey(at, branch), {
					...at,
					branch
				});
			}
		}
		return [...found.values()];
	}
	/** A repository's top folder, on the machine of the place it was found from. */
	function repoPlace(place, root) {
		return place.machine === void 0 ? { root } : {
			machine: place.machine,
			root
		};
	}
	/** What git says of the repository a place is in, and its worktrees, with their pull requests. */
	function gitOf(place, git) {
		if (place === void 0 || git === null) return { trees: [] };
		const repo = git.repos.find((one) => placeKey(one.place) === placeKey(place));
		if (repo === void 0) return { trees: [] };
		if (repo.blocked !== void 0) return {
			git: {
				branch: null,
				dirty: 0,
				up: 0,
				down: 0,
				blocked: blockedOf(repo.blocked)
			},
			trees: []
		};
		const at = repoPlace(place, repo.root);
		const pulls = new Map(git.pulls.map((one) => [pullKey(one.place, one.branch), {
			number: one.number,
			url: one.url
		}]));
		const pullOf = (branch) => branch === null ? void 0 : pulls.get(pullKey(at, branch));
		const pr = pullOf(repo.branch);
		return {
			git: {
				branch: repo.branch,
				dirty: repo.dirty,
				up: repo.ahead,
				down: repo.behind,
				...pr === void 0 ? {} : { pr }
			},
			trees: repo.worktrees.filter((tree) => !tree.main).map((tree) => {
				const treePr = pullOf(tree.branch);
				return {
					key: tree.path,
					path: tree.path,
					branch: tree.branch,
					...treePr === void 0 ? {} : { pr: treePr },
					items: []
				};
			})
		};
	}
	/** Puts each item whose folder is in a worktree under it, the deepest worktree first. */
	function intoTrees(items, trees) {
		if (trees.length === 0) return {
			items,
			trees
		};
		const deepest = [...trees].sort((a, b) => samePath(b.path).length - samePath(a.path).length);
		const under = new Map(trees.map((tree) => [tree.key, []]));
		const left = [];
		for (const item of items) {
			const cwd = item.cwd;
			const tree = cwd === void 0 ? void 0 : deepest.find((one) => inside(cwd, one.path));
			if (tree === void 0) left.push(item);
			else under.get(tree.key)?.push(item);
		}
		return {
			items: left,
			trees: trees.map((tree) => ({
				...tree,
				items: under.get(tree.key) ?? []
			}))
		};
	}
	/** The folder a session or an agent is in, as an item keeps it. */
	function folderOf(of) {
		const folder = of.place?.folder ?? of.cwd;
		return folder === void 0 || folder === "" ? {} : { cwd: folder };
	}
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
		if (agent.agent === "opencode") return {
			tile: "opencode",
			kindLabel: "OpenCode"
		};
		if (agent.agent === "pi") return {
			tile: "pi",
			kindLabel: "Pi"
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
	function marked(icon) {
		const mark = markOf(icon);
		return mark === void 0 ? {} : { mark };
	}
	/** An agent as a row of the list. */
	function agentItem(agent) {
		return {
			key: agent.key,
			type: "agent",
			title: titled(agent.title, agent.label),
			...agent.named === true ? { named: true } : {},
			...marked(agent.icon),
			state: agent.state,
			since: agent.since,
			pane: agent.pane,
			...folderOf(agent),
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
			case "waiting": return "reconnecting…";
			case "failed": return "offline";
			case "idle": return "Rex";
		}
	}
	/** How a machine is reached, as its row shows it. */
	function stateOf(host) {
		if (host.kind === "wsl") return host.state === "idle" ? "idle" : "up";
		if (host.kind !== "rex") return "up";
		switch (host.state) {
			case "connected": return "up";
			case "connecting": return "connecting";
			case "waiting": return "waiting";
			case "failed": return "offline";
			case "idle": return "idle";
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
			...folderOf(session),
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
		const reviewers = told.reviewers ?? [];
		const reviewing = new Set(reviewers.map((one) => one.pane));
		for (const agent of agents) {
			if (reviewing.has(agent.pane)) continue;
			const workspace = paneWorkspace.get(agent.pane);
			if (workspace !== void 0) put(workspace, agentItem(agent));
			else onServer.push(agentItem(agent));
		}
		/** Reviewers of no one session's changes, by the workspace their chat is in. */
		const spaceReviewers = /* @__PURE__ */ new Map();
		for (const reviewer of reviewers) {
			const owner = reviewer.source?.split("#")[0];
			let placed = false;
			for (const items of [...byWorkspace.values(), onServer]) {
				const at = owner === void 0 ? -1 : items.findIndex((item) => item.key === owner);
				const item = items[at];
				if (item === void 0) continue;
				items[at] = {
					...item,
					reviewers: [...item.reviewers ?? [], reviewerItem(reviewer)]
				};
				placed = true;
				break;
			}
			if (placed) continue;
			const workspace = paneWorkspace.get(reviewer.pane);
			if (workspace === void 0) continue;
			spaceReviewers.set(workspace, [...spaceReviewers.get(workspace) ?? [], reviewerItem(reviewer)]);
		}
		const inUse = told.focus?.workspace ?? told.workspaces.find((one) => one.current)?.name;
		const spaceOf = (workspace) => {
			const open = workspace.open || workspace.holds;
			const place = workspacePlace(workspace);
			const found = gitOf(open ? place : void 0, told.git);
			const placed = intoTrees(open ? inOrder(byWorkspace.get(workspace.name) ?? []) : [], found.trees);
			return {
				key: `local:${workspace.name}`,
				name: workspace.name,
				letter: letterOf(workspace.name),
				tint: tintOf(workspace.name),
				open,
				current: open && workspace.name === inUse,
				...workspace.holds ? { holds: true } : {},
				...place === void 0 ? {} : { place },
				...found.git === void 0 ? {} : { git: found.git },
				items: placed.items,
				trees: placed.trees,
				...open && spaceReviewers.has(workspace.name) ? { reviewers: spaceReviewers.get(workspace.name) ?? [] } : {}
			};
		};
		const listed = new Set(told.hosts.filter((host) => host.kind === "wsl").map((host) => host.id));
		const hostOf = (workspace) => typeof workspace.host === "string" && listed.has(workspace.host) ? workspace.host : void 0;
		const local = told.workspaces.filter((workspace) => hostOf(workspace) === void 0).map(spaceOf);
		return told.hosts.map((host) => {
			if (host.kind === "local") return {
				id: host.id,
				kind: host.kind,
				label: host.label,
				meta: metaOf(host),
				state: "up",
				adds: true,
				spaces: local
			};
			if (host.kind === "wsl") {
				const spaces = told.workspaces.filter((workspace) => hostOf(workspace) === host.id).map(spaceOf);
				return {
					id: host.id,
					kind: host.kind,
					label: host.label,
					meta: metaOf(host),
					state: stateOf(host),
					adds: true,
					spaces
				};
			}
			const spaces = (host.sessions ?? []).map((session) => {
				const place = session.shown && host.kind === "rex" ? serverPlace(told.sessions) : void 0;
				const found = gitOf(place, told.git);
				const placed = intoTrees(session.shown ? inOrder(onServer.splice(0)) : [], found.trees);
				return {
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
					...place === void 0 ? {} : { place },
					...found.git === void 0 ? {} : { git: found.git },
					items: placed.items,
					trees: placed.trees
				};
			});
			return {
				id: host.id,
				kind: host.kind,
				label: host.label,
				meta: metaOf(host),
				state: stateOf(host),
				...host.reason === void 0 || host.reason === "" ? {} : { reason: host.reason },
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
		const position = read["position"];
		return {
			position: position === "right" || position === "hidden" ? position : DEFAULT_SETTINGS.position,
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
	/** Where the colours the user gave workspaces are kept, by the workspace's key. */
	var COLOURS_KEY = "colours";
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
		agents: null,
		git: null
	};
	var settings = settingsOf(null);
	var pinned = [];
	var colours = {};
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
			colours,
			settings,
			review,
			agents: told.agents === null ? "missing" : "on",
			git: told.git === null ? "missing" : "on"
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
			agents,
			git: told.git
		};
		publish();
		readGit().catch(note("git"));
	}
	/** How the review by session stands, as Git review last said; null where it can't say. */
	var review = null;
	var hearingReview = false;
	/** Reads how the review by session stands: the sessions' changed files, summed by key. */
	async function reviewNow() {
		try {
			const told = await lume.services.call(GIT.plugin, GIT.reviewState);
			if (!hearingReview) {
				hearingReview = true;
				try {
					lume.services.onEvent(GIT.plugin, GIT.review, () => {
						readGit().catch(note("git"));
					});
				} catch (error) {
					hearingReview = false;
					note("the review's changes")(error);
				}
			}
			const sessions = {};
			for (const one of Array.isArray(told?.sessions) ? told.sessions : []) {
				const entry = one;
				if (typeof entry.key !== "string" || typeof entry.files !== "number" || typeof entry.open !== "number") continue;
				const before = sessions[entry.key] ?? {
					files: 0,
					open: 0
				};
				sessions[entry.key] = {
					files: before.files + entry.files,
					open: before.open + entry.open
				};
			}
			return {
				open: told?.open === true,
				filter: typeof told?.filter === "string" ? told.filter : null,
				sessions
			};
		} catch {
			return null;
		}
	}
	/** The agents Git review asked to review; none where it can't say. */
	async function reviewersNow() {
		try {
			const listed = await lume.services.call(GIT.plugin, GIT.reviewers);
			return (Array.isArray(listed) ? listed : []).filter((one) => typeof one === "object" && one !== null && typeof one.pane === "string");
		} catch {
			return [];
		}
	}
	var gitReading = null;
	var gitAgain = false;
	var pullsAsked = "";
	var pullsAt = 0;
	var hearingGit = false;
	/** Listens for Git review saying a repository changed, once it was there to be asked. */
	function hearGit() {
		if (hearingGit) return;
		hearingGit = true;
		try {
			lume.services.onEvent(GIT.plugin, GIT.status, () => {
				readGit().catch(note("git"));
			});
		} catch (error) {
			hearingGit = false;
			note("git's changes")(error);
		}
	}
	function present(value) {
		return value !== null && value !== void 0 && typeof value === "object";
	}
	/** The pull requests of the branches there are: asked again when a branch changes, or after a while. */
	async function pullsNow(repos) {
		const asks = pullsOf(repos);
		const asked = JSON.stringify(asks);
		if (asked === pullsAsked && Date.now() - pullsAt < 6e4) return told.git?.pulls ?? [];
		pullsAsked = asked;
		pullsAt = Date.now();
		if (asks.length === 0) return [];
		try {
			const listed = await lume.services.call(GIT.plugin, GIT.pull, { places: asks });
			return (Array.isArray(listed) ? listed : []).filter(present);
		} catch {
			return [];
		}
	}
	/** Asks Git review about the workspaces' repositories; one reading at a time. */
	function readGit() {
		if (gitReading) {
			gitAgain = true;
			return gitReading;
		}
		gitReading = readGitNow().finally(() => {
			gitReading = null;
			if (gitAgain) {
				gitAgain = false;
				readGit().catch(note("git"));
			}
		});
		return gitReading;
	}
	async function readGitNow() {
		let repos;
		try {
			const listed = await lume.services.call(GIT.plugin, GIT.status, { places: placesOf(told) });
			hearGit();
			repos = (Array.isArray(listed) ? listed : []).filter(present);
		} catch {
			pullsAsked = "";
			if (told.git !== null || review !== null) {
				told = {
					...told,
					git: null
				};
				review = null;
				publish();
			}
			return;
		}
		const [pulls, reviewed, asked] = await Promise.all([
			pullsNow(repos),
			reviewNow(),
			reviewersNow()
		]);
		const next = {
			repos,
			pulls
		};
		if (JSON.stringify(next) === JSON.stringify(told.git) && JSON.stringify(reviewed) === JSON.stringify(review) && JSON.stringify(asked) === JSON.stringify(told.reviewers ?? [])) return;
		told = {
			...told,
			git: next,
			reviewers: asked
		};
		review = reviewed;
		publish();
	}
	var gitTimer = null;
	/** Asks git again every little while: more often while the sidebar is on show. */
	function pollGit() {
		if (gitTimer !== null) lume.timers.clearTimeout(gitTimer);
		gitTimer = lume.timers.setTimeout(() => {
			gitTimer = null;
			readGit().catch(note("git")).finally(pollGit);
		}, open.size > 0 ? GIT_OPEN_MS : GIT_HIDDEN_MS);
	}
	pollGit();
	lume.workspace.onListChange((workspaces) => {
		told = {
			...told,
			workspaces
		};
		readGit().catch(note("git"));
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
	/** Tells the settings page what the settings are now. */
	function tellSettings() {
		lume.views.post(VIEWS.settings, EVENTS.settings, settings).catch(() => void 0);
	}
	/**
	* Puts the sidebar where `position` says, in every window and in those that show it later.
	* At the start it is only moved, never opened or folded away: Lume keeps whether the user had it
	* open, and the code may have been started by the user's own toggle, which opening would undo.
	*/
	function place(position, starting) {
		if (starting && position === "hidden") return;
		lume.commands.execute("lume.panel.place", {
			panel: PANEL,
			area: position,
			open: !starting
		}).catch(note("where the sidebar goes"));
	}
	lume.settings.onChange((given) => {
		const before = settings.position;
		settings = settingsOf(given);
		if (settings.position !== before) place(settings.position, false);
		publish();
		tellSettings();
	});
	lume.settings.get().then((given) => {
		settings = settingsOf(given);
		place(settings.position, true);
		publish();
		tellSettings();
	}).catch(note("the settings"));
	lume.kv.get(PINNED_KEY).then((stored) => {
		pinned = Array.isArray(stored) ? stored.filter((key) => typeof key === "string") : [];
		publish();
	}).catch(note("the pinned rows"));
	lume.kv.get(COLOURS_KEY).then((stored) => {
		colours = Object.fromEntries(Object.entries(typeof stored === "object" && stored !== null && !Array.isArray(stored) ? stored : {}).filter((entry) => isColour(entry[1])));
		publish();
	}).catch(note("the workspaces' colours"));
	/** Gives a workspace a colour, by its key, or takes its colour away (`null`) for its tint. */
	async function colourSpace(key, colour) {
		const { [key]: _old, ...rest } = colours;
		colours = colour === null ? rest : {
			...rest,
			[key]: colour
		};
		publish();
		await lume.kv.set(COLOURS_KEY, colours);
	}
	lume.views.onOpen((view) => {
		if (view.view === VIEWS.settings) {
			tellSettings();
			return;
		}
		open.add(view.instance);
		pollGit();
		readAll().catch(note("what the sidebar shows"));
	});
	lume.views.onClose((view) => {
		if (view.view === VIEWS.settings) return;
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
	lume.views.handle(CALLS.settings, () => settings);
	lume.views.handle(CALLS.setSetting, async (args) => {
		const key = text(args, "key");
		if (!SETTING_KEYS.includes(key)) throw new lume.LumeError("invalid", `the sidebar has no setting called ${key}`);
		const value = args?.["value"] ?? null;
		await lume.settings.set(key, value);
		return null;
	});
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
	lume.views.handle(CALLS.connectHost, async (args) => {
		await lume.hosts.connect(text(args, "host"));
	});
	lume.views.handle(CALLS.unblockGit, async (args) => {
		const fix = args?.["fix"];
		if (fix !== "allow" && fix !== "sign-in") throw new lume.LumeError("invalid", "the call needs `fix`");
		await lume.services.call(GIT.plugin, GIT.unblock, {
			machine: text(args, "machine"),
			how: fix
		});
		await readGit();
	});
	lume.views.handle(CALLS.openFolder, async (args) => {
		const host = args?.["host"];
		if (typeof host === "string" && told.hosts.some((one) => one.id === host && one.kind === "wsl")) await lume.commands.execute("lume.workspace.open-folder", { host });
		else await lume.commands.execute("lume.workspace.open-folder");
	});
	lume.views.handle(CALLS.emptyWorkspace, async (args) => {
		const host = text(args, "host");
		const found = told.hosts.find((one) => one.id === host);
		if (found?.kind === "rex") {
			await lume.hosts.show(host);
			return;
		}
		if (found?.kind !== "local" && found?.kind !== "wsl") throw new lume.LumeError("invalid", `workspaces are not added on ${found?.label ?? host} from here`);
		const workspaces = await lume.workspace.list();
		await lume.commands.execute("lume.workspace.new", {
			name: freeName(workspaces.map((workspace) => workspace.name)),
			...found.kind === "wsl" ? { host } : {}
		});
	});
	lume.views.handle(CALLS.renameWorkspace, async (args) => {
		const name = text(args, "name");
		const to = text(args, "to").trim();
		if (to === "" || to === name) return null;
		if (told.workspaces.find((one) => one.current)?.name !== name) await lume.commands.execute("lume.workspace.switch", { name });
		await lume.commands.execute("lume.workspace.rename", { name: to });
		const colour = colours[`local:${name}`];
		if (colour !== void 0) {
			await colourSpace(`local:${name}`, null);
			await colourSpace(`local:${to}`, colour);
		}
		return null;
	});
	lume.views.handle(CALLS.spaceColour, async (args) => {
		const colour = args?.["colour"];
		await colourSpace(text(args, "key"), isColour(colour) ? colour : null);
		return null;
	});
	lume.views.handle(CALLS.closeWorkspace, async (args) => {
		await lume.commands.execute("lume.workspace.close", { name: text(args, "name") });
		return null;
	});
	lume.views.handle(CALLS.deleteWorkspace, async (args) => {
		try {
			await lume.commands.execute("lume.workspace.delete", { name: text(args, "name") });
		} catch (error) {
			if (error instanceof lume.LumeError && error.code === "denied") return null;
			throw error;
		}
		if (colours[`local:${text(args, "name")}`] !== void 0) await colourSpace(`local:${text(args, "name")}`, null);
		return null;
	});
	/** Opens a terminal in a workspace. The new tab is the workspace in use's: that one is put on show first. */
	async function newTerminal(name) {
		if (told.workspaces.find((one) => one.current)?.name !== name) await lume.commands.execute("lume.workspace.switch", { name });
		await lume.commands.execute("lume.tab.new");
	}
	lume.views.handle(CALLS.newTerminal, async (args) => {
		await newTerminal(text(args, "name"));
	});
	/**
	* Where an agent of a workspace runs, as Coding agents is told it: the workspace's folder,
	* with the distribution of WSL it is in, since the agent runs there too.
	*/
	function agentPlace(name) {
		const workspace = told.workspaces.find((one) => one.name === name);
		const root = typeof workspace?.root === "string" && workspace.root !== "" ? workspace.root : void 0;
		const machine = root !== void 0 && workspace?.host?.startsWith("wsl:") ? workspace.host : void 0;
		const label = told.hosts.find((one) => one.id === machine)?.label ?? machine ?? "";
		return {
			...root !== void 0 ? { cwd: root } : {},
			...machine !== void 0 ? {
				machine,
				label
			} : {}
		};
	}
	/** One of the agents Coding agents says a new session can be, as it said it. */
	function choiceOf(value) {
		const one = value;
		if (typeof one !== "object" || one === null) return null;
		const { agent, profile, label, form, icon } = one;
		if (typeof agent !== "string" || typeof label !== "string" || form !== "chat" && form !== "terminal") return null;
		const mark = markOf(icon);
		const drawn = mark === void 0 ? {} : { icon: mark };
		return {
			agent,
			label,
			form,
			tile: tileOf({
				agent,
				label
			}).tile,
			...typeof profile === "string" ? { profile } : {},
			...drawn
		};
	}
	/** What a new session in a workspace can be besides a terminal: none where Coding agents can't say. */
	async function choicesIn(name) {
		if (told.agents === null) return [];
		let answer;
		try {
			answer = await lume.services.call(AGENTS.plugin, AGENTS.starts, {
				workspace: name,
				...agentPlace(name)
			});
		} catch (error) {
			lume.log.warn("what a new session can be could not be read", error);
			return [];
		}
		const starts = answer?.starts;
		const choices = [];
		for (const one of Array.isArray(starts) ? starts : []) {
			const choice = choiceOf(one);
			if (choice !== null) choices.push(choice);
		}
		return choices;
	}
	lume.views.handle(CALLS.add, async (args) => {
		const name = text(args, "name");
		const choices = await choicesIn(name);
		if (choices.length === 0) await newTerminal(name);
		return { choices };
	});
	lume.views.handle(CALLS.newSession, async (args) => {
		const name = text(args, "name");
		if (told.agents === null) {
			await newTerminal(name);
			return;
		}
		const { agent, profile, form } = args ?? {};
		if (form !== void 0 && form !== "chat" && form !== "terminal") throw new lume.LumeError("invalid", "a new session is shown as a chat or in a terminal");
		if (!told.workspaces.find((one) => one.name === name)?.current) await lume.commands.execute("lume.workspace.switch", { name });
		await lume.services.call(AGENTS.plugin, AGENTS.start, {
			job: "sessions",
			...typeof profile === "string" ? { profile } : typeof agent === "string" ? { agent } : {},
			...form !== void 0 ? { form } : {},
			...agentPlace(name)
		});
	});
	lume.views.handle(CALLS.openUrl, async (args) => {
		const url = text(args, "url");
		if (!/^https:\/\//i.test(url)) throw new lume.LumeError("invalid", "only https addresses are opened");
		await lume.commands.execute("lume.app.open", { uri: url });
	});
	lume.views.handle(CALLS.reviewSession, async (args) => {
		const key = args?.["key"];
		if (key !== null && typeof key !== "string") throw new lume.LumeError("invalid", "the call needs `key`, or null");
		await lume.services.call(GIT.plugin, GIT.reviewOpen, { session: key });
		await readGit();
	});
	lume.views.handle(CALLS.openFinding, async (args) => {
		await lume.services.call(GIT.plugin, GIT.reviewOpen, {
			session: null,
			path: text(args, "path")
		});
		await readGit();
	});
	lume.views.handle(CALLS.renameSession, async (args) => {
		const title = args?.["title"];
		await lume.services.call(AGENTS.plugin, AGENTS.rename, {
			key: text(args, "key"),
			title: typeof title === "string" ? title : null
		});
		return null;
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