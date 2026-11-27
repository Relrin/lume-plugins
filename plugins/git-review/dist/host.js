(function() {
	// src/shared.ts
	/**
	* What the plugin's code and its views say to each other, written once for both: the
	* names of the calls and the events, the shapes that travel, and the plugin's own
	* kinds of failure.
	*/
	/** The calls a view makes of the plugin's code, by name. */
	var CALLS = {
		/** Everything a view shows of the repository: `Snapshot`. */
		snapshot: "snapshot",
		/** Reads the repository again now. */
		refresh: "refresh",
		/** Follows another of the repositories that are known. */
		useRepository: "use-repository",
		/** One file's changes, as a patch with its hunks: `FileDiff`. */
		diff: "diff",
		/** Both sides of a file whole, for showing the lines around a change. */
		contents: "contents",
		/** Shows a file (or a commit) in the review view, opening the view if need be. */
		show: "show",
		stage: "stage",
		unstage: "unstage",
		stageHunk: "stage-hunk",
		unstageHunk: "unstage-hunk",
		/** Marks hunks accepted or rejected, or takes the marks away. */
		mark: "mark",
		/** A note on a line is added, changed, resolved or deleted. */
		note: "note",
		/** Reverts the rejected hunks in the working tree, after the user agreed. */
		apply: "apply",
		/** Sends each pending note to whom it is for, then reverts the rejected hunks. */
		send: "send",
		/** Sends one note alone to whom it is for, or to someone named. */
		askToFix: "ask-to-fix",
		commit: "commit",
		undoCommit: "undo-commit",
		push: "push",
		pull: "pull",
		fetch: "fetch",
		branches: "branches",
		switchBranch: "switch-branch",
		stash: "stash",
		stashAct: "stash-act",
		/** A stretch of the history, as git writes it: a `HistoryStream`. */
		history: "history",
		/** The files a commit changed: `FileEntry[]`. */
		commitFiles: "commit-files",
		/** What the views keep of how the user likes diffs shown. */
		setDisplay: "set-display",
		/** Has an agent write the commit message from what is staged: a `Drafted`. */
		draftCommit: "draft-commit",
		/** Pushes the branch and has an agent write a pull request for it: a `PullDraft`. */
		draftPull: "draft-pull",
		/** Stops a draft that is being written, by the ticket it was asked with. */
		cancelDraft: "cancel-draft",
		/** Puts text on the clipboard. */
		copy: "copy",
		/** Opens the page a pull request is made on, with what was written: an `Opened`. */
		openPull: "open-pull",
		/** Asks the user to let git be run on another machine: `{ machine }`. */
		allowMachine: "allow-machine",
		/** Has the user sign in to another machine that wants them to: `{ machine }`. */
		signIn: "sign-in"
	};
	/** The events the plugin's code sends its views. */
	var EVENTS = {
		/** The repository, its files, the marks or the notes changed: a new `Snapshot`. */
		snapshot: "snapshot",
		/** One of the calls that take their time is over: an `Outcome`. */
		outcome: "outcome",
		/** More of a draft that is being written: a `DraftPiece`. */
		draft: "draft"
	};
	/**
	* The calls that may take longer than a view may wait for an answer: those that go to
	* a server, and those the user is asked about first. They answer at once, and how
	* they went comes as an `outcome` event with the ticket the view gave.
	*/
	var SLOW = [
		CALLS.apply,
		CALLS.send,
		CALLS.askToFix,
		CALLS.commit,
		CALLS.undoCommit,
		CALLS.push,
		CALLS.pull,
		CALLS.fetch,
		CALLS.stashAct,
		CALLS.draftCommit,
		CALLS.draftPull,
		CALLS.allowMachine,
		CALLS.signIn
	];
	/** What the agents plugin's settings call each. */
	var JOB_LABELS = {
		review: "Git review",
		commit: "Commit messages",
		pr: "PR descriptions"
	};
	/** The plugin's views, by the names the manifest gives them. */
	var VIEWS = {
		review: "review",
		changes: "changes"
	};
	/**
	* The plugin's own kinds of failure. Its code throws them as a `LumeError` with one of
	* these codes; a view finds the code on the error it catches.
	*/
	var FAILURES = {
		/** No folder that is known is inside a git repository. */
		noRepository: "git.no-repository",
		/** Git is not installed, or could not be run. */
		noGit: "git.unavailable",
		/** Git ran and failed; `data` is a `GitFailure`. */
		failed: "git.failed",
		/** A patch did not apply, as when the file changed under it; `data` too. */
		patchRejected: "git.patch-rejected",
		/** There is nothing to commit, or no message. */
		nothingToCommit: "git.nothing-to-commit",
		/** The user said no when asked. */
		declined: "git.declined",
		/** No agents plugin is installed, or no agent is running. */
		noAgent: "git.no-agent",
		/** No profile is chosen for this kind of work; `data` is `{ job }`. */
		jobOff: "git.job-off",
		/**
		* The user has not let git be run on the machine the repository is on. This and the
		* kinds below that are of another machine have a `MachineFailure` as `data`.
		*/
		notAllowed: "git.not-allowed",
		/** The machine wants the user to sign in before anything can be run there. */
		signIn: "git.sign-in",
		/** No session is on the machine any more, or it cannot be reached. */
		notConnected: "git.not-connected",
		/** The repository's folder is not there any more. */
		folderGone: "git.folder-gone",
		/** What was asked for needs an agent, and agents run on this machine alone. */
		elsewhere: "git.elsewhere"
	};
	/** Whether two places are the same repository. */
	function samePlace(a, b) {
		if (!a || !b) return false;
		return (a.machine ?? "") === (b.machine ?? "") && a.root === b.root;
	}
	var DISPLAY_DEFAULT = {
		layout: "stacked",
		markers: "bars",
		inline: "word",
		backgrounds: true,
		wrap: false
	};
	/** The name the marks of a file's entry are kept under. */
	function markKey(path, staged) {
		return `${staged ? "s" : "w"}:${path}`;
	}
	/**
	* The format `git log` is given for the history: the commit, its parents, who wrote
	* it and when, the names at it, and its subject last, since only that is free text.
	*/
	var LOG_FORMAT = `${[
		"%H",
		"%P",
		"%an",
		"%at",
		"%D",
		"%s"
	].join("%x1f")}%x1e`;
	// src/host/patch.ts
	function letter(code) {
		return "MADRCUT".includes(code) ? code : "M";
	}
	/** Reads `git status --porcelain=v2 --branch -z`. */
	function parseStatus(text) {
		const parts = text.split("\0");
		let oid = null;
		let branch = null;
		let upstream = null;
		let ahead = 0;
		let behind = 0;
		const files = [];
		const entry = (path, status, staged, more = {}) => ({
			path,
			status,
			staged,
			untracked: false,
			conflicted: false,
			added: 0,
			removed: 0,
			binary: false,
			...more
		});
		for (let at = 0; at < parts.length; at++) {
			const part = parts[at] ?? "";
			if (part === "") continue;
			if (part.startsWith("# ")) {
				const [, key, ...rest] = part.split(" ");
				const value = rest.join(" ");
				if (key === "branch.oid") oid = value === "(initial)" ? null : value;
				else if (key === "branch.head") branch = value === "(detached)" ? null : value;
				else if (key === "branch.upstream") upstream = value;
				else if (key === "branch.ab") {
					const found = /^\+(\d+) -(\d+)$/.exec(value);
					if (found) {
						ahead = Number(found[1]);
						behind = Number(found[2]);
					}
				}
				continue;
			}
			const kind = part[0];
			if (kind === "?") {
				files.push(entry(part.slice(2), "?", false, { untracked: true }));
				continue;
			}
			if (kind === "1" || kind === "2") {
				const fields = part.split(" ");
				const xy = fields[1] ?? "..";
				const skip = kind === "1" ? 8 : 9;
				const path = fields.slice(skip).join(" ");
				let from;
				if (kind === "2") {
					from = parts[at + 1];
					at += 1;
				}
				const index = xy[0] ?? ".";
				const tree = xy[1] ?? ".";
				if (index !== ".") {
					const renamed = index === "R" || index === "C";
					files.push(entry(path, letter(index), true, renamed && from ? { from } : {}));
				}
				if (tree !== ".") {
					const renamed = tree === "R" || tree === "C";
					files.push(entry(path, letter(tree), false, renamed && from ? { from } : {}));
				}
				continue;
			}
			if (kind === "u") {
				const path = part.split(" ").slice(10).join(" ");
				files.push(entry(path, "U", false, { conflicted: true }));
			}
		}
		return {
			oid,
			branch,
			upstream,
			ahead,
			behind,
			files
		};
	}
	/** Reads `git diff --numstat -z`: the counts of each file, by its path now. */
	function parseNumstat(text) {
		const counts = /* @__PURE__ */ new Map();
		const parts = text.split("\0");
		for (let at = 0; at < parts.length; at++) {
			const part = parts[at] ?? "";
			if (part === "") continue;
			const [added = "", removed = "", ...rest] = part.split("	");
			let path = rest.join("	");
			if (path === "") {
				path = parts[at + 2] ?? "";
				at += 2;
			}
			const binary = added === "-";
			counts.set(path, {
				added: binary ? 0 : Number(added) || 0,
				removed: binary ? 0 : Number(removed) || 0,
				binary
			});
		}
		return counts;
	}
	/**
	* Reads `git grep -c -z -e ''`: how many lines each file has, by its path. A file with
	* no line, or one that is not text, is not in it.
	*/
	function parseLineCounts(text) {
		const counts = /* @__PURE__ */ new Map();
		const each = /([^\0]+)\0(\d+)\n/g;
		for (let found = each.exec(text); found !== null; found = each.exec(text)) counts.set(found[1] ?? "", Number(found[2]));
		return counts;
	}
	/** Where each file's part of a patch begins. */
	var FILE_START = /^diff --/gm;
	var PLAIN_START = "diff --git a/";
	/** The path a file has now, from the lines its part of a patch begins with. */
	function pathOfPart(part) {
		if (!part.startsWith(PLAIN_START)) return null;
		const hunk = part.indexOf("\n@@ ");
		const head = (hunk === -1 ? part : part.slice(0, hunk)).split("\n");
		let old = null;
		for (const line of head) {
			if (line.startsWith("rename to ")) return line.slice(10);
			if (line.startsWith("copy to ")) return line.slice(8);
			if (line.startsWith("+++ b/")) return line.slice(6).replace(/\t$/, "");
			if (line.startsWith("--- a/")) old = line.slice(6).replace(/\t$/, "");
		}
		if (old !== null) return old;
		const names = (head[0] ?? "").slice(13);
		const length = (names.length - 3) / 2;
		const path = names.slice(0, length);
		return Number.isInteger(length) && names.slice(length) === ` b/${path}` ? path : null;
	}
	/**
	* Cuts a patch of many files into each file's own, by the path the file has now, as
	* `git diff` of that file alone would have written it. A file whose path cannot be
	* told from its lines (git wrote it in quotes, or the file is in conflict) is left
	* out, and so is the last one of a patch that was cut short.
	*/
	function splitFiles(patch, cutShort = false) {
		const starts = [];
		FILE_START.lastIndex = 0;
		for (let found = FILE_START.exec(patch); found !== null; found = FILE_START.exec(patch)) starts.push(found.index);
		const files = /* @__PURE__ */ new Map();
		const whole = cutShort ? starts.length - 1 : starts.length;
		for (let at = 0; at < whole; at++) {
			const part = patch.slice(starts[at], starts[at + 1]);
			const path = pathOfPart(part);
			if (path !== null && path !== "" && !path.startsWith("\"")) files.set(path, part);
		}
		return files;
	}
	/** A short name for some text: the same text always has the same one. */
	function hash(text) {
		let one = 2166136261;
		let two = 16777619;
		for (let at = 0; at < text.length; at++) {
			const code = text.charCodeAt(at);
			one = Math.imul(one ^ code, 16777619);
			two = Math.imul(two ^ code, 2246822507) + 2654435769;
		}
		return (one >>> 0).toString(36) + (two >>> 0).toString(36);
	}
	var HUNK = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
	/**
	* Cuts one file's patch at its hunks. A hunk's key comes from its lines and not from
	* where it is, so it stays the same while a change above it moves it down; two hunks
	* with the very same lines are told apart by their order.
	*/
	function splitPatch(patch) {
		const lines = patch.split("\n");
		if (lines[lines.length - 1] === "") lines.pop();
		const first = lines.findIndex((line) => HUNK.test(line));
		const head = first === -1 ? lines : lines.slice(0, first);
		const binary = head.some((line) => line.startsWith("Binary files ") || line.startsWith("GIT binary patch"));
		const header = head.length === 0 ? "" : `${head.join("\n")}\n`;
		const hunks = [];
		if (first === -1) return {
			header,
			hunks,
			binary
		};
		const seen = /* @__PURE__ */ new Map();
		let at = first;
		while (at < lines.length) {
			const found = HUNK.exec(lines[at] ?? "");
			if (!found) break;
			let end = at + 1;
			while (end < lines.length && !HUNK.test(lines[end] ?? "")) end += 1;
			const body = lines.slice(at + 1, end);
			let added = 0;
			let removed = 0;
			for (const line of body) if (line.startsWith("+")) added += 1;
			else if (line.startsWith("-")) removed += 1;
			const base = hash(body.join("\n"));
			const count = seen.get(base) ?? 0;
			seen.set(base, count + 1);
			hunks.push({
				key: count === 0 ? base : `${base}.${count}`,
				header: lines[at] ?? "",
				oldStart: Number(found[1]),
				oldLines: found[2] === void 0 ? 1 : Number(found[2]),
				newStart: Number(found[3]),
				newLines: found[4] === void 0 ? 1 : Number(found[4]),
				added,
				removed,
				text: `${lines.slice(at, end).join("\n")}\n`
			});
			at = end;
		}
		return {
			header,
			hunks,
			binary
		};
	}
	/** A patch of some of a file's hunks, by their keys, in the file's order. */
	function patchOf(split, keys) {
		const chosen = split.hunks.filter((hunk) => keys.has(hunk.key));
		if (chosen.length === 0) return null;
		return split.header + chosen.map((hunk) => hunk.text).join("");
	}
	/**
	* Both sides of a file, from a patch that was made with the whole file as its
	* context: the old side is the lines that stayed and those that went, the new side
	* those that stayed and those that came.
	*/
	function sidesOf(patch) {
		const split = splitPatch(patch);
		if (split.hunks.length === 0) return {
			old: null,
			new: null
		};
		const old = [];
		const now = [];
		let oldEnds = true;
		let newEnds = true;
		for (const hunk of split.hunks) {
			const lines = hunk.text.split("\n").slice(1);
			if (lines[lines.length - 1] === "") lines.pop();
			let last = "both";
			for (const line of lines) {
				const mark = line[0];
				const text = line.slice(1);
				if (mark === "+") {
					now.push(text);
					last = "new";
				} else if (mark === "-") {
					old.push(text);
					last = "old";
				} else if (mark === "\\") {
					if (last !== "new") oldEnds = false;
					if (last !== "old") newEnds = false;
				} else {
					old.push(text);
					now.push(text);
					last = "both";
				}
			}
		}
		const created = /^new file mode /m.test(split.header) || /^--- \/dev\/null$/m.test(split.header);
		const deleted = /^deleted file mode /m.test(split.header) || /^\+\+\+ \/dev\/null$/m.test(split.header);
		const whole = (lines, ends) => lines.join("\n") + (ends ? "\n" : "");
		return {
			old: created ? null : whole(old, oldEnds),
			new: deleted ? null : whole(now, newEnds)
		};
	}
	/** The format `git stash list` is given, for `parseStashes`. */
	var STASH_FORMAT = [
		"%gd",
		"%at",
		"%gs"
	].join("") + "";
	/** Reads `git stash list --format=<STASH_FORMAT>`. */
	function parseStashes(text) {
		const stashes = [];
		for (const record of text.split("")) {
			const [ref = "", time = "", ...message] = record.replace(/^\n+/, "").split("");
			const found = /^stash@\{(\d+)\}$/.exec(ref);
			if (!found) continue;
			stashes.push({
				ref,
				index: Number(found[1]),
				time: Number(time) || 0,
				message: message.join("")
			});
		}
		return stashes;
	}
	/** A path as it is shown and compared: with `/`, without one at its end. */
	function tidyPath(path) {
		const slashed = path.replace(/\\/g, "/");
		return slashed.length > 1 ? slashed.replace(/\/+$/, "") : slashed;
	}
	/** The last part of a path. */
	function baseName(path) {
		const tidy = tidyPath(path);
		return tidy.slice(tidy.lastIndexOf("/") + 1) || tidy;
	}
	// src/host/git.ts
	/**
	* Running git. Every command goes through `git()`, which runs it in the repository's
	* folder with a fixed environment: no prompts, no pager, no colours, messages in one
	* language, and paths written as they are. A command that fails is the plugin's own
	* kind of failure, with what git said.
	*
	* A repository is a `Place`: its top folder, and the machine it is on where that is
	* another. There git is the one installed on that machine, run by Lume where the
	* session is, and the folder is a path of that machine's.
	*/
	/** How long a command that stays on this machine may take, and one that goes to a server. */
	var LOCAL_MS = 3e4;
	var REMOTE_MS = 12e4;
	/** The most of a command's output that is kept. */
	var OUTPUT_MAX = 8388608;
	/**
	* How many untracked files have their lines counted, and how long their paths may be
	* together: one command is given them all.
	*/
	var UNTRACKED_COUNTED = 400;
	var UNTRACKED_PATHS_MAX = 16e3;
	/**
	* The most that is kept of the patch of every changed file together. The plugin's code
	* takes it in one piece, so it is kept to what is quickly taken; the files past it are
	* read one by one.
	*/
	var TOGETHER_MAX = 2097152;
	/** How many of them are counted by a command of their own, where the one gave nothing. */
	var COUNTED_ALONE = 40;
	var ENV = {
		GIT_TERMINAL_PROMPT: "0",
		GIT_OPTIONAL_LOCKS: "0",
		GIT_PAGER: "cat",
		LC_ALL: "C"
	};
	var FIXED = [
		"-c",
		"core.quotepath=false",
		"-c",
		"color.ui=false",
		"-c",
		"core.fsmonitor=false"
	];
	function fail$1(code, message, data) {
		throw new lume.LumeError(code, message, data);
	}
	/** The machine `at` is on, as the call to run a program there names it. */
	function machineOf(at) {
		return at.machine === void 0 ? {} : { machine: at.machine };
	}
	/**
	* What Lume says of a machine where a program could not be run there, as one of the
	* plugin's kinds of failure with the machine named. Anything else is left as it was.
	*/
	function machineFailure(at, error) {
		const code = error instanceof lume.LumeError ? String(error.code) : "failed";
		const told = error instanceof lume.LumeError ? error.data : null;
		const machine = at.machine ?? "";
		const label = typeof told?.label === "string" && told.label !== "" ? told.label : at.label ?? machine;
		const data = {
			machine,
			label
		};
		switch (code) {
			case "machine_not_allowed": fail$1(FAILURES.notAllowed, `Git review is not allowed to run git on ${label}.`, data);
			case "sign_in": fail$1(FAILURES.signIn, `${label} wants you to sign in before git can run there.`, data);
			case "not_connected":
			case "unavailable": fail$1(FAILURES.notConnected, `${label} is not connected.`, data);
			case "program_missing": fail$1(FAILURES.noGit, `There is no git on ${label}.`, data);
			case "cannot_run": fail$1(FAILURES.noGit, `${label} cannot run programs for Lume, so git cannot be run there.`, data);
			case "folder_missing": fail$1(FAILURES.folderGone, `${at.root} is not there on ${label} any more.`, data);
			default: throw error;
		}
	}
	/** The first line git wrote of what went wrong, without its `fatal:` or `error:`. */
	function reason(stderr, fallback) {
		return (stderr.split("\n").map((one) => one.trim()).find((one) => one !== "") ?? fallback).replace(/^(fatal|error): /, "");
	}
	/** Runs git in the folder of `at`, on its machine, and gives what it wrote. */
	async function git(at, args, options = {}) {
		const command = `git ${args.join(" ")}`;
		let ran;
		try {
			ran = await lume.process.run("git", [...FIXED, ...args], {
				cwd: at.root,
				...machineOf(at),
				env: ENV,
				maxOutput: Math.min(options.maxOutput ?? OUTPUT_MAX, OUTPUT_MAX),
				timeoutMs: options.remote || at.machine !== void 0 ? REMOTE_MS : LOCAL_MS,
				...options.stdin === void 0 ? {} : { stdin: options.stdin }
			});
		} catch (error) {
			if (at.machine !== void 0) machineFailure(at, error);
			const code = error instanceof lume.LumeError ? String(error.code) : "failed";
			if (code === "not_found" || code === "unavailable") fail$1(FAILURES.noGit, error instanceof Error ? error.message : "git could not be run");
			throw error;
		}
		const code = ran.code ?? null;
		if (ran.timedOut) fail$1(FAILURES.failed, `${args[0] ?? "git"} took too long and was stopped`, {
			command,
			stderr: ran.stderr,
			code
		});
		if (code !== 0 && !(code !== null && options.accept?.includes(code))) fail$1(options.failure ?? FAILURES.failed, reason(ran.stderr, `${command} failed`), {
			command,
			stderr: ran.stderr.slice(0, 4e3),
			code
		});
		return {
			stdout: ran.stdout,
			stderr: ran.stderr,
			code,
			truncated: ran.truncated
		};
	}
	/**
	* The top folder of the repository a folder is in, on the machine of `at`; null when
	* git ran and said it is in none. Where git could not be asked, that is thrown, and
	* says nothing of whether the folder is in a repository.
	*/
	async function rootOf(at) {
		const ran = await git(at, ["rev-parse", "--show-toplevel"], { accept: [128] });
		const root = ran.stdout.trim();
		return ran.code === 0 && root !== "" ? tidyPath(root) : null;
	}
	var ZERO_DEVICE = "/dev/null";
	/** A merge, rebase, cherry-pick or revert that is under way. */
	async function operation(root) {
		const heads = [
			["MERGE_HEAD", "Merging"],
			["REBASE_HEAD", "Rebasing"],
			["CHERRY_PICK_HEAD", "Cherry-picking"],
			["REVERT_HEAD", "Reverting"]
		];
		const at = (await Promise.all(heads.map(([ref]) => git(root, [
			"rev-parse",
			"-q",
			"--verify",
			ref
		], { accept: [1, 128] })))).findIndex((ran) => ran.code === 0);
		return at === -1 ? null : heads[at]?.[1] ?? null;
	}
	/**
	* How many lines each of some untracked files has. One command counts the lines of
	* them all; a file it says nothing of has no lines or is not text, and which of the
	* two is asked of a command of its own.
	*/
	async function countUntracked(root, paths) {
		if (paths.length === 0) return [];
		const lines = await git(root, [
			"grep",
			"--untracked",
			"--no-color",
			"-c",
			"-I",
			"-z",
			"-e",
			"",
			"--",
			...paths
		], { accept: [1] }).then((ran) => parseLineCounts(ran.stdout), () => /* @__PURE__ */ new Map());
		let alone = 0;
		return Promise.all(paths.map((path) => {
			const found = lines.get(path);
			if (found !== void 0) return {
				added: found,
				removed: 0,
				binary: false
			};
			if (alone >= COUNTED_ALONE) return void 0;
			alone += 1;
			return git(root, [
				"diff",
				"--no-index",
				"--numstat",
				"-z",
				"--",
				ZERO_DEVICE,
				path
			], { accept: [1] }).then((ran) => [...parseNumstat(ran.stdout).values()][0], () => void 0);
		}));
	}
	/**
	* Reads the tree: the branch, and every changed file with its counts. `before` is the
	* tree as it was last read: the lines of what is staged, or of what is not, are
	* counted beside the status only where there was something of that kind, and after it
	* where the status says there now is.
	*/
	async function readTree(root, before = null) {
		const numstat = (staged) => git(root, [
			"diff",
			...staged ? ["--cached"] : [],
			"--numstat",
			"-z",
			"-M"
		]);
		const had = (staged) => before === null || before.files.some((file) => !file.untracked && file.staged === staged);
		const early = {
			false: had(false) ? numstat(false) : null,
			true: had(true) ? numstat(true) : null
		};
		early.false?.catch(() => void 0);
		early.true?.catch(() => void 0);
		const status = await git(root, [
			"status",
			"--porcelain=v2",
			"--branch",
			"-z",
			"--untracked-files=all"
		]);
		const read = parseStatus(status.stdout);
		const has = (staged) => read.files.some((file) => !file.untracked && file.staged === staged);
		const untracked = [];
		let length = 0;
		for (const file of read.files) {
			if (!file.untracked) continue;
			length += file.path.length + 1;
			if (untracked.length >= UNTRACKED_COUNTED || length > UNTRACKED_PATHS_MAX) break;
			untracked.push(file);
		}
		const [unstaged, staged, counted] = await Promise.all([
			early.false ?? (has(false) ? numstat(false) : null),
			early.true ?? (has(true) ? numstat(true) : null),
			countUntracked(root, untracked.map((file) => file.path))
		]);
		const counts = {
			false: parseNumstat(unstaged?.stdout ?? ""),
			true: parseNumstat(staged?.stdout ?? "")
		};
		const ofUntracked = new Map(untracked.map((file, at) => [file.path, counted[at]]));
		const files = read.files.map((file) => {
			const found = file.untracked ? ofUntracked.get(file.path) : counts[String(file.staged)].get(file.path);
			return found ? {
				...file,
				...found
			} : file;
		});
		const conflicted = files.some((file) => file.conflicted);
		return {
			repository: {
				root: root.root,
				...root.machine === void 0 ? {} : {
					machine: root.machine,
					machineLabel: root.label ?? root.machine
				},
				name: baseName(root.root),
				branch: read.branch,
				head: read.oid === null ? null : read.oid.slice(0, 8),
				upstream: read.upstream,
				ahead: read.ahead,
				behind: read.behind,
				operation: conflicted || read.branch === null ? await operation(root) : null
			},
			files,
			print: [
				status.stdout,
				unstaged?.stdout ?? "",
				staged?.stdout ?? "",
				counted.map((one) => one?.added).join()
			].join("")
		};
	}
	/** The arguments that make one file's patch. */
	function diffArgs(file, context) {
		const shape = [
			"--no-color",
			"--no-ext-diff",
			"--patch",
			context,
			"-M"
		];
		if (file.untracked) return [
			"diff",
			"--no-index",
			...shape,
			"--",
			ZERO_DEVICE,
			file.path
		];
		const paths = file.from === void 0 ? [file.path] : [file.from, file.path];
		return [
			"diff",
			...file.staged ? ["--cached"] : [],
			...shape,
			"--",
			...paths
		];
	}
	/**
	* The patch of every file git knows that changed, staged or not, in one piece: the
	* same as each file's own patch, one after another.
	*/
	function diffOfAll(root, staged) {
		return git(root, [
			"diff",
			...staged ? ["--cached"] : [],
			"--no-color",
			"--no-ext-diff",
			"--patch",
			"-U3",
			"-M"
		], { maxOutput: TOGETHER_MAX });
	}
	/** One file's patch, as git writes it. */
	function diffOf(root, file, whole = false) {
		return git(root, diffArgs(file, whole ? "-U1000000" : "-U3"), { accept: [1] });
	}
	/** The most of a patch that is read for an agent: a little more than it is given. */
	var FOR_AGENT_MAX = 262144;
	/** The tree with nothing in it, which a repository's first commit is compared with. */
	var EMPTY_TREE = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
	/**
	* The changes `git diff` shows for `what`: `["--cached"]` for what is staged, or
	* commits. Anything in it the user typed must have been looked at first; it is given
	* to git after the mark that ends its options.
	*/
	async function changesOf(root, what) {
		const [stat, patch] = await Promise.all([git(root, [
			"diff",
			"--no-color",
			"--no-ext-diff",
			"--stat=120",
			"-M",
			...what
		]), git(root, [
			"diff",
			"--no-color",
			"--no-ext-diff",
			"--patch",
			"-U3",
			"-M",
			...what
		], { maxOutput: FOR_AGENT_MAX })]);
		return {
			stat: stat.stdout,
			patch: patch.stdout,
			cut: patch.truncated
		};
	}
	/** Commits as `git diff` is given them, after the mark that ends its options. */
	function commits(...revisions) {
		return [
			"--end-of-options",
			...revisions,
			"--"
		];
	}
	/** Whether `revision` names a commit. */
	async function isCommit(root, revision) {
		return (await git(root, [
			"rev-parse",
			"-q",
			"--verify",
			"--end-of-options",
			`${revision}^{commit}`
		], { accept: [1, 128] })).code === 0;
	}
	/** What one commit changed, compared with its first parent, or with nothing if it has none. */
	async function commitChanges(root, revision) {
		return changesOf(root, commits(await isCommit(root, `${revision}^`) ? `${revision}^` : EMPTY_TREE, revision));
	}
	/** The subjects of the last commits, newest first; none in a repository without any. */
	async function lastSubjects(root, count) {
		const ran = await git(root, [
			"log",
			`-n${count}`,
			"--format=%s"
		], { accept: [128] });
		return ran.code === 0 ? ran.stdout.split("\n").filter((line) => line.trim() !== "") : [];
	}
	/** The commits `git log` lists for `what`, each with its subject and what it says below. */
	async function commitsText(root, what) {
		const ran = await git(root, [
			"log",
			"--no-merges",
			"-n100",
			"--format=- %h %s%n%w(0,4,4)%b",
			...what
		], {
			maxOutput: FOR_AGENT_MAX,
			accept: [128]
		});
		return ran.code === 0 ? ran.stdout.split("\n").filter((line) => line.trim() !== "").join("\n") : "";
	}
	/** The branch this one follows on the server, as `origin/main`, where it follows one. */
	async function upstreamOf(root) {
		const ran = await git(root, [
			"rev-parse",
			"-q",
			"--verify",
			"--abbrev-ref",
			"@{upstream}"
		], { accept: [1, 128] });
		const name = ran.stdout.trim();
		return ran.code === 0 && name !== "" ? name : null;
	}
	/** The files git does not know yet, so many of them at most. */
	async function untrackedPaths(root, most) {
		return (await git(root, [
			"ls-files",
			"--others",
			"--exclude-standard",
			"-z"
		], { maxOutput: 262144 })).stdout.split("\0").filter((path) => path !== "").slice(0, most);
	}
	/**
	* The branch a pull request would merge into: the one the server calls its main
	* branch, or else `main`, or else `master`, on the server before here.
	*/
	async function baseOf(root) {
		const head = await git(root, [
			"symbolic-ref",
			"-q",
			"--short",
			"refs/remotes/origin/HEAD"
		], { accept: [1, 128] });
		const main = head.stdout.trim();
		if (head.code === 0 && main.startsWith("origin/")) return {
			name: main.slice(7),
			ref: main
		};
		for (const ref of [
			"origin/main",
			"origin/master",
			"main",
			"master"
		]) if (await isCommit(root, ref)) return {
			name: ref.replace(/^origin\//, ""),
			ref
		};
		return null;
	}
	/** The address of the remote called `origin`, where there is one. */
	async function remoteAddress(root) {
		const ran = await git(root, [
			"remote",
			"get-url",
			"origin"
		], { accept: [
			1,
			2,
			128
		] });
		const address = ran.stdout.trim();
		return ran.code === 0 && address !== "" ? address : null;
	}
	/** What a commit did to one file, as a patch. */
	function commitDiffOf(root, hash, path, whole = false) {
		return git(root, [
			"show",
			"--format=",
			"--no-color",
			"--no-ext-diff",
			"--patch",
			whole ? "-U1000000" : "-U3",
			"-M",
			hash,
			"--",
			path
		]);
	}
	/** The files a commit changed, with their counts. */
	async function commitFiles(root, hash) {
		const [names, numbers] = await Promise.all([git(root, [
			"show",
			"--format=",
			"--name-status",
			"-z",
			"-M",
			hash
		]), git(root, [
			"show",
			"--format=",
			"--numstat",
			"-z",
			"-M",
			hash
		])]);
		const counts = parseNumstat(numbers.stdout);
		const parts = names.stdout.split("\0").filter((part) => part !== "");
		const files = [];
		for (let at = 0; at < parts.length; at++) {
			const code = parts[at] ?? "";
			const renamed = code.startsWith("R") || code.startsWith("C");
			const from = renamed ? parts[at + 1] : void 0;
			const path = parts[at + (renamed ? 2 : 1)] ?? "";
			at += renamed ? 2 : 1;
			const found = counts.get(path);
			files.push({
				path,
				...from === void 0 ? {} : { from },
				status: "MADRCT".includes(code[0] ?? "") ? code[0] : "M",
				staged: false,
				untracked: false,
				conflicted: false,
				added: found?.added ?? 0,
				removed: found?.removed ?? 0,
				binary: found?.binary ?? false
			});
		}
		return files;
	}
	async function stashes(root) {
		return parseStashes((await git(root, [
			"stash",
			"list",
			`--format=${STASH_FORMAT}`
		])).stdout);
	}
	/**
	* Starts git writing a stretch of the history, newest first and no commit before its
	* children, from every branch and tag. What it writes is read from the program's
	* output as it comes.
	*/
	async function historyLog(root, skip, limit) {
		try {
			return await startLog(root, skip, limit);
		} catch (error) {
			if (root.machine !== void 0) machineFailure(root, error);
			throw error;
		}
	}
	function startLog(root, skip, limit) {
		return lume.process.spawn("git", [
			...FIXED,
			"log",
			"--date-order",
			"--decorate=full",
			`--format=${LOG_FORMAT}`,
			`--skip=${skip}`,
			`-n${limit}`,
			"HEAD",
			"--branches",
			"--remotes",
			"--tags"
		], {
			cwd: root.root,
			...machineOf(root),
			env: ENV
		});
	}
	async function branches(root) {
		const ran = await git(root, [
			"for-each-ref",
			"--format=%(HEAD)%09%(refname)",
			"--sort=-committerdate",
			"refs/heads",
			"refs/remotes"
		]);
		const found = [];
		for (const line of ran.stdout.split("\n")) {
			const [head = "", ref = ""] = line.split("	");
			if (ref === "" || ref.endsWith("/HEAD")) continue;
			const remote = ref.startsWith("refs/remotes/");
			found.push({
				name: ref.replace(/^refs\/(heads|remotes)\//, ""),
				current: head === "*",
				remote
			});
		}
		return found;
	}
	// src/host/recipients.ts
	var NOBODY = {
		sessions: [],
		starts: [],
		jobs: {}
	};
	function text(value) {
		return typeof value === "string" && value !== "" ? value : void 0;
	}
	/** Where a session is, as the agents plugin tells of it, if that is another machine. */
	function placeOf(value) {
		const told = value ?? {};
		const machine = text(told["machine"]);
		if (machine === void 0) return {};
		const folder = text(told["folder"]);
		return { place: {
			machine,
			label: text(told["label"]) ?? machine,
			...folder === void 0 ? {} : { folder }
		} };
	}
	/**
	* The sessions an agents plugin that only knows terminals tells of: each a pane, the
	* program in it, and its title.
	*/
	function fromList(found) {
		if (!Array.isArray(found)) return NOBODY;
		const sessions = [];
		for (const one of found) {
			const pane = text(one?.["pane"]);
			if (pane === void 0) continue;
			const program = text(one["program"]) ?? "agent";
			const cwd = text(one["cwd"]);
			sessions.push({
				id: pane,
				pane,
				kind: "terminal",
				label: program,
				title: text(one["title"]) ?? program,
				...cwd === void 0 ? {} : { cwd },
				...placeOf(one["place"])
			});
		}
		return {
			sessions,
			starts: [],
			jobs: {}
		};
	}
	/** What an agents plugin that knows chats and profiles tells of, taken with care. */
	function fromTargets(found) {
		const told = found ?? {};
		const sessions = [];
		for (const one of Array.isArray(told["sessions"]) ? told["sessions"] : []) {
			if (text(one?.pane) === void 0) continue;
			sessions.push({
				id: text(one.id) ?? one.pane,
				pane: one.pane,
				kind: one.kind === "chat" ? "chat" : "terminal",
				...text(one.agent) === void 0 ? {} : { agent: one.agent },
				label: text(one.label) ?? "agent",
				title: text(one.title) ?? text(one.label) ?? "agent",
				...text(one.cwd) === void 0 ? {} : { cwd: one.cwd },
				...placeOf(one.place),
				...one.busy === true ? { busy: true } : {}
			});
		}
		const starts = [];
		for (const one of Array.isArray(told["starts"]) ? told["starts"] : []) {
			const agent = text(one?.agent);
			if (agent === void 0) continue;
			starts.push({
				...text(one.profile) === void 0 ? {} : { profile: one.profile },
				agent,
				label: text(one.label) ?? agent
			});
		}
		const chosen = told["jobs"] ?? {};
		const jobs = {};
		for (const job of [
			"review",
			"commit",
			"pr"
		]) {
			const profile = text(chosen[job]?.profile);
			if (profile !== void 0) jobs[job] = {
				profile,
				label: text(chosen[job]?.label) ?? profile
			};
		}
		return {
			sessions,
			starts,
			jobs
		};
	}
	/** A recipient as a view gave it, or none if it is not one. */
	function recipientOf(value) {
		const given = value ?? {};
		if (given["kind"] === "session") {
			const pane = text(given["pane"]);
			return pane === void 0 ? void 0 : {
				kind: "session",
				pane
			};
		}
		if (given["kind"] !== "new") return void 0;
		const profile = text(given["profile"]);
		const agent = text(given["agent"]);
		return {
			kind: "new",
			...profile === void 0 ? {} : { profile },
			...agent === void 0 ? {} : { agent }
		};
	}
	/** A folder as it is compared: a drive's letter and a Windows path's case do not count. */
	function folded(path) {
		const tidy = tidyPath(path);
		return /^[a-z]:\//i.test(tidy) || tidy.startsWith("//") ? tidy.toLowerCase() : tidy;
	}
	/** Whether a folder is the repository's top folder or inside it. */
	function inFolder(cwd, root) {
		if (cwd === void 0 || root === null) return false;
		const inner = folded(cwd);
		const outer = folded(root);
		return inner === outer || inner.startsWith(outer.endsWith("/") ? outer : `${outer}/`);
	}
	/**
	* Whether a session is in the repository: on the same machine, and in its top folder
	* or inside it. A folder of another machine is never taken for one of this one, nor
	* the other way round.
	*/
	function inRepository(one, at) {
		if (at === null) return false;
		if (at.machine === void 0) return one.place === void 0 && inFolder(one.cwd, at.root);
		return one.place?.machine === at.machine && inFolder(one.place.folder, at.root);
	}
	/** What tells one recipient from another. */
	function keyOf$1(to) {
		return to.kind === "session" ? `s:${to.pane}` : `n:${to.profile ?? ""}:${to.agent ?? ""}`;
	}
	/** The start a new session's recipient names, where there is such a one. */
	function startOf(to, reach) {
		if (to.kind !== "new") return void 0;
		if (to.profile !== void 0) return reach.starts.find((one) => one.profile === to.profile);
		return reach.starts.find((one) => one.profile === void 0 && one.agent === to.agent);
	}
	/** Whether a recipient can be sent to now: a session must still be open. */
	function reachable(to, reach) {
		if (to.kind === "session") return reach.sessions.some((one) => one.pane === to.pane);
		return true;
	}
	/**
	* Who a note that names nobody goes to: the session in this repository if there is
	* exactly one; or a new session with the profile reviews are done with, if one is
	* chosen; or the first session there is.
	*
	* For a repository on another machine a new session is no one: agents are started on
	* this machine, where that repository's folder is not. There it is a session on that
	* machine, the one in the repository or else the first.
	*/
	function defaultRecipient(at, reach) {
		const here = reach.sessions.filter((one) => inRepository(one, at));
		const [only] = here;
		if (here.length === 1 && only) return {
			kind: "session",
			pane: only.pane
		};
		if (at?.machine !== void 0) {
			const there = here[0] ?? reach.sessions.find((one) => one.place?.machine === at.machine);
			return there ? {
				kind: "session",
				pane: there.pane
			} : null;
		}
		if (reach.jobs.review) return {
			kind: "new",
			profile: reach.jobs.review.profile
		};
		const [first] = reach.sessions;
		return first ? {
			kind: "session",
			pane: first.pane
		} : null;
	}
	var TITLE_MAX = 32;
	/** A recipient in a few words, as in "to Claude · fix the tax rounding". */
	function labelOf(to, reach) {
		if (to.kind === "session") {
			const session = reach.sessions.find((one) => one.pane === to.pane);
			if (!session) return "a session that is closed";
			const title = session.title.trim();
			if (title === "" || title.toLowerCase() === session.label.toLowerCase()) return session.label;
			return `${session.label} · ${title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX)}…` : title}`;
		}
		const name = startOf(to, reach)?.label ?? (to.profile !== void 0 && to.profile === reach.jobs.review?.profile ? reach.jobs.review.label : to.profile ?? to.agent);
		return name === void 0 ? "a new reviewer" : `a new ${name} reviewer`;
	}
	/**
	* Parts the notes by whom they are for, sessions that are open first and new ones
	* after. A note for a session that is gone, or for nobody, goes to `fallback`; with
	* `everyone`, all of them go there. The rejected changes go with the fallback's notes,
	* or alone to it when it has none.
	*/
	function groupNotes(notes, reach, fallback, rejected, everyone) {
		const usual = everyone ?? fallback;
		const held = /* @__PURE__ */ new Map();
		const left = [];
		let moved = 0;
		for (const note of notes) {
			let to = everyone ?? note.to ?? usual;
			if (to !== null && !reachable(to, reach)) {
				to = usual !== null && reachable(usual, reach) ? usual : null;
				if (to !== null) moved += 1;
			}
			if (to === null) {
				left.push(note);
				continue;
			}
			const key = keyOf$1(to);
			const group = held.get(key) ?? {
				to,
				notes: []
			};
			group.notes.push(note);
			held.set(key, group);
		}
		let carrier = null;
		if (rejected) {
			if (usual !== null && reachable(usual, reach)) {
				carrier = keyOf$1(usual);
				if (!held.has(carrier)) held.set(carrier, {
					to: usual,
					notes: []
				});
			} else carrier = [...held.keys()][0] ?? null;
		}
		return {
			groups: [...held.entries()].map(([key, group]) => ({
				to: group.to,
				label: labelOf(group.to, reach),
				notes: group.notes,
				rejected: key === carrier
			})).sort((a, b) => Number(a.to.kind === "new") - Number(b.to.kind === "new")),
			moved,
			left
		};
	}
	/**
	* Sends to each recipient in turn. One that fails does not stop the others; after the
	* user said no to one, the rest are not asked about.
	*/
	async function deliverAll(groups, deliver, isDecline) {
		const went = [];
		let declined = false;
		for (const group of groups) {
			if (declined) {
				went.push({
					group,
					went: "skipped",
					why: "not asked after you declined"
				});
				continue;
			}
			try {
				await deliver(group);
				went.push({
					group,
					went: "sent"
				});
			} catch (error) {
				if (isDecline(error)) {
					declined = true;
					went.push({
						group,
						went: "declined",
						why: "declined"
					});
				} else went.push({
					group,
					went: "failed",
					why: error instanceof Error ? error.message : String(error)
				});
			}
		}
		return went;
	}
	// src/host/places.ts
	/** What tells a folder of one machine from the same path on another. */
	function placeKey(at) {
		return at.machine === void 0 ? at.root : `${at.machine}\n${at.root}`;
	}
	/** A place, with what to call its machine where that is another. */
	function knownOf(machine, label, folder) {
		return machine === void 0 ? { root: folder } : {
			machine,
			label: label ?? machine,
			root: folder
		};
	}
	/**
	* A folder as a session reported it, as a path: a `file://` address is taken apart,
	* and anything else is a path already.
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
	/** What a session's `cwd` report says, as a path of this machine: its `url`. */
	function reportedFolder(details) {
		const told = details ?? {};
		const url = typeof told["url"] === "string" ? told["url"] : null;
		if (url !== null && url !== "") return folderOf(url);
		const cwd = told["cwd"];
		return typeof cwd === "string" && cwd !== "" ? folderOf(cwd) : null;
	}
	/** Where a session is, as its `place` report or its entry gives it, if that has a folder. */
	function reportedPlace(details) {
		const told = details ?? {};
		const machine = told["machine"];
		const folder = told["folder"];
		if (typeof machine !== "string" || machine === "" || typeof folder !== "string" || folder === "") return null;
		return {
			machine,
			label: typeof told["label"] === "string" && told["label"] !== "" ? told["label"] : machine,
			root: folder
		};
	}
	// src/host/review.ts
	var KIND = {
		change: "Change requested",
		question: "Question",
		nit: "Nit"
	};
	function where(note) {
		const lines = note.endLine !== void 0 && note.endLine !== note.line ? `${note.line}-${note.endLine}` : String(note.line);
		return `${note.path}:${lines}${note.side === "deletions" ? " (removed line)" : ""}`;
	}
	function quoted(text) {
		return text.split("\n").slice(0, 6).map((line) => `    > ${line}`);
	}
	function one(note, number) {
		const lines = [`${number === null ? "" : `${number}. `}[${KIND[note.kind]}] ${where(note)}`];
		if (note.quote.trim() !== "") lines.push(...quoted(note.quote));
		for (const line of note.text.split("\n")) lines.push(`    ${line}`);
		return lines;
	}
	function heading(repository) {
		if (!repository) return "Review of your changes:";
		const branch = repository.branch ?? repository.head ?? "";
		return `Review of your changes in ${repository.name}${branch === "" ? "" : ` (${branch})`}:`;
	}
	/** A whole review: the notes, then the changes that were rejected. */
	function reviewText(repository, notes, rejected) {
		const lines = [heading(repository), ""];
		notes.forEach((note, at) => {
			lines.push(...one(note, at + 1), "");
		});
		if (rejected.length > 0) {
			lines.push("Rejected changes, which I am reverting in the working tree:");
			for (const file of rejected) for (const hunk of file.hunks) lines.push(`  - ${file.path} ${hunk.header}`);
			lines.push("");
		}
		const asks = notes.some((note) => note.kind === "question");
		lines.push(notes.length === 0 ? "Do not bring the rejected changes back." : `Please address ${notes.length === 1 ? "this note" : "these notes"}${asks ? ", and answer the questions before changing anything they are about" : ""}.`);
		return lines.join("\n");
	}
	/** One note alone, as a request to fix what it says. */
	function noteText(repository, note) {
		const ask = note.kind === "question" ? "Please answer this:" : "Please fix this:";
		return [
			heading(repository),
			"",
			...one(note, null),
			"",
			ask
		].join("\n");
	}
	// src/host/jobs.ts
	/**
	* Work an agent does once and answers in text: a commit message, a pull request, a
	* review. The agents plugin runs it with the profile the user chose for that kind of
	* work, and declines whatever the agent asks leave for; this only starts the run and
	* asks after it until it is over.
	*/
	/** A piece of work that did not get done, with the plugin's kind of failure. */
	var JobFailure = class extends Error {
		code;
		data;
		constructor(code, message, data) {
			super(message);
			this.code = code;
			this.data = data;
			this.name = "JobFailure";
		}
	};
	function codeOf$1(error) {
		const code = error?.code;
		return typeof code === "string" ? code : "failed";
	}
	function wordsOf$1(error) {
		return error instanceof Error ? error.message : String(error);
	}
	/** The line that says a kind of work has no profile. */
	function offLine(job) {
		return `No profile is set for ${JOB_LABELS[job]}. Choose one in Coding agents settings.`;
	}
	/** A failure of the agents plugin as one of this plugin's. */
	function failure(job, error) {
		if (error instanceof JobFailure) return error;
		const code = codeOf$1(error);
		if (code === "agents.job-off") return new JobFailure(FAILURES.jobOff, offLine(job), { job });
		if (code === "not_found" || code === "denied") return new JobFailure(FAILURES.noAgent, "The Coding agents add-on is not installed, or is older than this needs.");
		return new JobFailure(FAILURES.failed, wordsOf$1(error));
	}
	/** Starts a run and gives its ticket. With a profile named, that one does the work. */
	async function startJob(call, job, prompt, cwd, profile) {
		try {
			const started = await call("run", {
				job,
				...profile === void 0 ? {} : { profile },
				prompt,
				cwd,
				allow: "deny"
			});
			if (typeof started?.ticket !== "string" || started.ticket === "") throw new JobFailure(FAILURES.failed, "The agents add-on did not start the run.");
			return started.ticket;
		} catch (error) {
			throw failure(job, error);
		}
	}
	/**
	* Asks after a run: what the agent said since `after`, and whether it is over. The
	* answer is waited for a while when there is nothing new. With `cancel` the run is
	* stopped first.
	*/
	async function stepJob(call, job, ticket, after, cancel = false) {
		let told;
		try {
			told = await call("result", {
				ticket,
				after,
				...cancel ? { cancel: true } : {}
			}) ?? {};
		} catch (error) {
			throw failure(job, error);
		}
		const state = told["state"];
		return {
			state: state === "done" || state === "failed" || state === "cancelled" ? state : "running",
			text: typeof told["text"] === "string" ? told["text"] : "",
			at: typeof told["at"] === "number" ? told["at"] : after,
			...typeof told["stop"] === "string" ? { stop: told["stop"] } : {},
			...typeof told["message"] === "string" ? { message: told["message"] } : {}
		};
	}
	/** Runs a piece of work to its end and gives the whole answer. */
	async function runJob(call, job, prompt, cwd, options = {}) {
		const ticket = await startJob(call, job, prompt, cwd, options.profile);
		options.onTicket?.(ticket);
		let text = "";
		let at = 0;
		for (;;) {
			const step = await stepJob(call, job, ticket, at, options.cancelled?.() === true);
			at = step.at;
			if (step.text !== "") {
				text += step.text;
				options.onText?.(step.text);
			}
			if (step.state === "running") continue;
			if (step.state === "failed") throw new JobFailure(FAILURES.failed, step.message ?? "The agent could not finish.");
			return {
				text,
				stopped: step.state === "cancelled",
				...step.stop === void 0 ? {} : { stop: step.stop }
			};
		}
	}
	// src/host/prompts.ts
	/**
	* What an agent is asked when it writes a commit message, a pull request or a review:
	* the changes as git shows them, and at the end the form the answer is wanted in. And
	* what is made of the answer, since an agent does not always keep to the form.
	*/
	/** The most of a patch an agent is given, in characters. */
	var PATCH_MAX$1 = 204800;
	/** The most of a list of commits an agent is given. */
	var LOG_MAX = 16384;
	var CUT_NOTE = "[The patch was cut here: it is longer than is sent. The list of files above is complete.]";
	/** A patch no longer than `max`, ended at the end of a line. */
	function capPatch(patch, max = PATCH_MAX$1) {
		if (patch.length <= max) return {
			text: patch,
			cut: false
		};
		const end = patch.lastIndexOf("\n", max);
		return {
			text: patch.slice(0, end <= 0 ? max : end + 1),
			cut: true
		};
	}
	/** A list of commits no longer than is sent. */
	function capLog(log, max = LOG_MAX) {
		const tidy = log.trim();
		if (tidy.length <= max) return tidy;
		const end = tidy.lastIndexOf("\n", max);
		return `${tidy.slice(0, end <= 0 ? max : end)}\n[… more commits are not listed]`;
	}
	function changesText(changes) {
		const patch = capPatch(changes.patch);
		return [
			"Files changed:",
			changes.stat.trimEnd() === "" ? "(none listed)" : changes.stat.trimEnd(),
			"",
			"Patch:",
			patch.text.trimEnd(),
			...patch.cut || changes.cut === true ? [CUT_NOTE] : []
		];
	}
	var HANDS_OFF = "Do not change any file and do not run anything that changes the repository.";
	/** Asks for a commit message for what is staged. */
	function commitPrompt(changes, subjects) {
		return [
			"Write the git commit message for the staged changes below.",
			"",
			"- A subject line in the imperative, 72 characters at most, with no full stop.",
			"- Where the change needs explaining: an empty line, then a short body wrapped at 72 characters that says what changed and why.",
			"- Write it the way this repository's recent commits are written, where they share a way (a prefix such as \"fix:\", capitals).",
			"- No trailers: no Co-Authored-By, no Signed-off-by, nothing about who or what wrote it.",
			`- ${HANDS_OFF} Everything needed is below.`,
			"",
			...subjects.length === 0 ? [] : [
				"Recent commits here:",
				...subjects.map((subject) => `  ${subject}`),
				""
			],
			...changesText(changes),
			"",
			"Answer with the commit message only: no introduction, no code fence, no quotation marks."
		].join("\n");
	}
	/** Asks for the title and description of a pull request. */
	function pullPrompt(branch, base, commits, changes) {
		return [
			`Write the title and the description of a pull request that merges the branch "${branch}" into "${base}".`,
			"",
			"- The title: one line, 72 characters at most, saying what the branch does.",
			"- The description, in Markdown: what changes and why, in a few sentences or a short list; then how it was tested, if the commits say. Leave out what is not known.",
			`- ${HANDS_OFF} Everything needed is below.`,
			"",
			"Commits on the branch:",
			capLog(commits) === "" ? "(none)" : capLog(commits),
			"",
			...changesText(changes),
			"",
			"Answer in this form and with nothing else: the first line is the title, then an empty line, then the description in Markdown."
		].join("\n");
	}
	/** Asks for a review of some changes. `what` names them: "main...HEAD", "the uncommitted changes". */
	function reviewPrompt(what, commits, changes, untracked = []) {
		return [
			`Review ${what} in this repository.`,
			"",
			"- Look for bugs, mistakes in the logic, cases that are not handled, and anything that would break what calls the changed code. Matters of taste come last, if at all.",
			"- You may read other files here to understand the change.",
			`- ${HANDS_OFF}`,
			"",
			...capLog(commits) === "" ? [] : [
				"Commits:",
				capLog(commits),
				""
			],
			...changesText(changes),
			...untracked.length === 0 ? [] : [
				"",
				"New files git does not know yet (read them if they matter):",
				...untracked.map((path) => `  ${path}`)
			],
			"",
			"Answer in plain text for a terminal: the findings, the most serious first, each with its file and line and what to do about it; then one line saying whether this is fit to merge. If nothing is wrong, say so in a line."
		].join("\n");
	}
	/** An answer without the code fence some agents put around it. */
	function unfenced(answer) {
		const text = answer.trim();
		const fenced = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(text);
		return fenced ? fenced[1].trim() : text;
	}
	/** A commit message as it goes into the box. */
	function tidyMessage(answer) {
		return unfenced(answer).split("\n").map((line) => line.trimEnd()).join("\n");
	}
	/** A title without what an agent may dress it in: a heading's marks, a label, quotes. */
	function bare(line) {
		let title = line.trim().replace(/^#+\s*/, "").replace(/^(title|pr title)\s*:\s*/i, "");
		title = title.replace(/^\*\*(.*)\*\*$/, "$1").trim();
		const quoted = /^(["'`])(.*)\1$/.exec(title);
		return (quoted ? quoted[2] : title).trim();
	}
	/** The title and the description in an agent's answer: the first line, and the rest. */
	function splitAnswer(answer) {
		const lines = unfenced(answer).split("\n");
		const first = lines.findIndex((line) => line.trim() !== "");
		if (first === -1) return {
			title: "",
			body: ""
		};
		const body = lines.slice(first + 1).join("\n").trim().replace(/^(description|body)\s*:\s*\n+/i, "");
		return {
			title: bare(lines[first]),
			body
		};
	}
	// src/host/range.ts
	/**
	* What is typed after `lume review`: a profile, and the commits to review. What is
	* typed is given to git, so it is looked at first: nothing that git could take for an
	* option, and nothing with spaces in it.
	*/
	var REVIEW_USAGE = "usage: lume review [--profile <name>] [<range>]";
	/** The longest range that is taken. */
	var RANGE_MAX = 256;
	/** Why a range cannot be given to git, or null if it can. */
	function checkRange(range) {
		if (range === "") return "the range is empty";
		if (range.length > RANGE_MAX) return "the range is too long";
		if (range.startsWith("-")) return `${range} is not a range of commits`;
		if (/[\s\u0000-\u001f\u007f]/.test(range)) return "a range has no spaces in it";
		return null;
	}
	/** Whether what was typed is one commit and not the way from one to another. */
	function isSingle(range) {
		return !range.includes("..");
	}
	/** The same commits for `git log`, which reads three dots as either side's own. */
	function forLog(range) {
		return range.replace("...", "..");
	}
	/** Reads what was typed after `lume review`. */
	function parseReview(argv) {
		let profile;
		let range;
		let plain = false;
		for (let at = 0; at < argv.length; at += 1) {
			const word = argv[at];
			if (!plain && word === "--") {
				plain = true;
				continue;
			}
			if (!plain && (word === "--help" || word === "-h")) return {
				ok: false,
				help: true,
				why: ""
			};
			if (!plain && word.startsWith("-")) {
				const cut = word.indexOf("=");
				const name = cut === -1 ? word : word.slice(0, cut);
				if (name !== "--profile" && name !== "-p") return {
					ok: false,
					help: false,
					why: `${name} is not an option of this command.`
				};
				let value = cut === -1 ? void 0 : word.slice(cut + 1);
				if (value === void 0) {
					at += 1;
					value = argv[at];
				}
				if (value === void 0 || value === "") return {
					ok: false,
					help: false,
					why: `${name} needs the name of a profile.`
				};
				profile = value;
				continue;
			}
			if (range !== void 0) return {
				ok: false,
				help: false,
				why: "only one range of commits is reviewed at a time."
			};
			const wrong = checkRange(word);
			if (wrong !== null) return {
				ok: false,
				help: false,
				why: `${wrong}.`
			};
			range = word;
		}
		return {
			ok: true,
			...profile === void 0 ? {} : { profile },
			...range === void 0 ? {} : { range }
		};
	}
	// src/host/cli.ts
	/**
	* The plugin's word on the command line: `lume review`, which has the profile chosen
	* for reviews look at some commits and prints what it finds as it comes.
	*
	* A word's command is called with what was typed, and then again and again with what
	* it gave back as `next`, until it gives a code; each call is answered within a short
	* while, so a long review is many calls.
	*/
	/** How many new files are named to the agent. */
	var UNTRACKED_NAMED = 100;
	/** Why an answer that ended is not whole, where it is not. */
	var CUT = {
		max_tokens: "the review was cut off: it reached the model's limit",
		max_turn_requests: "the agent stopped after as many steps as it takes in one turn",
		refusal: "the agent declined to go on with this",
		output_limit: "the review was cut off: it was longer than a run collects"
	};
	function record(value) {
		return typeof value === "object" && value !== null && !Array.isArray(value) ? value : {};
	}
	function wordsOf(error) {
		return error instanceof Error ? error.message : String(error);
	}
	function codeOf(error) {
		const code = error?.code;
		return typeof code === "string" ? code : "failed";
	}
	/** The changes that are not committed: staged, not staged, and the names of new files. */
	async function uncommitted(root) {
		const committed = await isCommit(root, "HEAD");
		const [changes, untracked] = await Promise.all([changesOf(root, committed ? commits("HEAD") : ["--cached"]), untrackedPaths(root, UNTRACKED_NAMED)]);
		return {
			what: "the changes that are not committed yet",
			commits: "",
			changes,
			untracked
		};
	}
	/**
	* What a range that was typed names. With none: what the branch has that the one it
	* follows on the server has not, or else what is not committed.
	*/
	async function subjectOf(root, range) {
		if (range === void 0) {
			const upstream = await upstreamOf(root);
			if (upstream !== null) {
				const changes = await changesOf(root, commits(`${upstream}...HEAD`));
				if (changes.patch.trim() !== "" || changes.stat.trim() !== "") return {
					what: `what this branch adds to ${upstream} (${upstream}...HEAD)`,
					commits: await commitsText(root, commits(`${upstream}..HEAD`)),
					changes,
					untracked: []
				};
			}
			return uncommitted(root);
		}
		if (isSingle(range)) {
			if (!await isCommit(root, range)) throw new lume.LumeError("invalid", `${range} is not a commit here.`);
			return {
				what: `the commit ${range}`,
				commits: await commitsText(root, ["-n1", ...commits(range)]),
				changes: await commitChanges(root, range),
				untracked: []
			};
		}
		return {
			what: `the changes ${range}`,
			commits: await commitsText(root, commits(forLog(range))),
			changes: await changesOf(root, commits(range)),
			untracked: []
		};
	}
	/** One call of `lume review`'s command. */
	async function reviewVerb(call, args) {
		const asked = record(args);
		const next = asked["next"];
		if (next === void 0 || next === null) {
			const parsed = parseReview(Array.isArray(asked["argv"]) ? asked["argv"].filter((word) => typeof word === "string") : []);
			if (!parsed.ok) {
				if (parsed.help) return {
					out: `${REVIEW_USAGE}\n`,
					code: 0
				};
				return {
					err: `lume review: ${parsed.why}\n${REVIEW_USAGE}\n`,
					code: 2
				};
			}
			const cwd = typeof asked["cwd"] === "string" ? asked["cwd"] : "";
			const root = cwd === "" ? null : await rootOf({ root: cwd }).catch(() => null);
			if (root === null) return {
				err: `lume review: not a git repository: ${cwd === "" ? "(no folder)" : cwd}\n`,
				code: 2
			};
			let subject;
			try {
				subject = await subjectOf({ root }, parsed.range);
			} catch (error) {
				const typed = codeOf(error) === FAILURES.failed || codeOf(error) === "invalid";
				return {
					err: `lume review: ${wordsOf(error)}\n`,
					code: typed ? 2 : 1
				};
			}
			const { changes, untracked } = subject;
			if (changes.patch.trim() === "" && changes.stat.trim() === "" && untracked.length === 0) return {
				out: "Nothing to review.\n",
				code: 0
			};
			try {
				return { next: {
					ticket: await startJob(call, "review", reviewPrompt(subject.what, subject.commits, changes, untracked), root, parsed.profile),
					at: 0,
					line: true
				} };
			} catch (error) {
				return {
					err: `lume review: ${wordsOf(error)}\n`,
					code: 1
				};
			}
		}
		const held = record(next);
		const ticket = typeof held["ticket"] === "string" ? held["ticket"] : "";
		const from = typeof held["at"] === "number" ? held["at"] : 0;
		let step;
		try {
			step = await stepJob(call, "review", ticket, from, asked["cancel"] === true);
		} catch (error) {
			return {
				err: `lume review: ${wordsOf(error)}\n`,
				code: 1
			};
		}
		const line = step.text === "" ? held["line"] !== false : step.text.endsWith("\n");
		if (step.state === "running") return {
			...step.text !== "" ? { out: step.text } : {},
			next: {
				ticket,
				at: step.at,
				line
			}
		};
		const ended = `${step.text}${line ? "" : "\n"}`;
		const printed = ended !== "" ? { out: ended } : {};
		if (step.state === "cancelled") return {
			...printed,
			code: 130
		};
		if (step.state === "failed") return {
			...printed,
			err: `lume review: ${step.message ?? "the review failed"}\n`,
			code: 1
		};
		const cut = step.stop !== void 0 ? CUT[step.stop] : void 0;
		return {
			...printed,
			...cut !== void 0 ? { err: `lume review: ${cut}\n` } : {},
			code: 0
		};
	}
	// src/host/remote.ts
	/** The longest address the application opens, in bytes. */
	var LINK_MAX = 2048;
	function parts(host, path) {
		const names = path.replace(/\.git\/?$/, "").split("/").filter((name) => name !== "");
		const repo = names.pop();
		if (host === "" || repo === void 0 || names.length === 0) return null;
		return {
			host: host.toLowerCase(),
			owner: names.join("/"),
			repo
		};
	}
	/**
	* Reads a remote's address in the forms git takes: `https://host/owner/repo.git`,
	* `git@host:owner/repo.git`, `ssh://git@host:22/owner/repo`. None for a folder or
	* anything else that names no host.
	*/
	function parseRemote(address) {
		const text = address.trim();
		const url = /^(?:https?|ssh|git|git\+ssh):\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(text);
		if (url) return parts(url[1], url[2]);
		const short = /^(?:[^@/\s]+@)?([^/:\s]{2,}):(?!\/)(.+)$/.exec(text);
		if (short) return parts(short[1], short[2]);
		return null;
	}
	/** Whether the page where a pull request is made is known for this remote. */
	function canOpen(remote) {
		return remote !== null && remote.host === "github.com";
	}
	/** A branch's name in an address: its slashes stay. */
	function inPath(name) {
		return name.split("/").map(encodeURIComponent).join("/");
	}
	/**
	* The page on GitHub that compares `branch` with `base` and offers a pull request,
	* with as much of the text filled in as the address can carry: the title and the
	* description, or the title, or neither.
	*/
	function compareUrl(remote, base, branch, title, body, max = LINK_MAX) {
		const page = `https://github.com/${inPath(remote.owner)}/${encodeURIComponent(remote.repo)}/compare/${inPath(base)}...${inPath(branch)}?expand=1`;
		const withTitle = title === "" ? page : `${page}&title=${encodeURIComponent(title)}`;
		const withAll = body === "" ? withTitle : `${withTitle}&body=${encodeURIComponent(body)}`;
		if (withAll.length <= max) return {
			url: withAll,
			carried: "all"
		};
		if (title !== "" && withTitle.length <= max) return {
			url: withTitle,
			carried: "title"
		};
		return {
			url: page,
			carried: "none"
		};
	}
	// src/host.ts
	/**
	* The plugin's code. It finds the repository the user is working in, reads it with
	* git, and keeps what the views show of it in one piece, the snapshot, which it sends
	* them whenever something in it changes. The views draw; everything that touches the
	* repository is done here, by git, when a view asks.
	*
	* What the user decides while reviewing (hunks accepted or rejected, notes on lines)
	* is kept with the plugin's data for each repository, so it is there again after a
	* restart. Nothing in the repository changes because of a mark or a note: rejected
	* hunks are reverted only when the user applies the review, and is asked first.
	*
	* A terminal need not be on this machine: one in WSL, over SSH or on a Rex server is
	* somewhere else, and its repository is read with the git that is there. That needs the
	* user's word for each machine, which the view asks for when the user presses its
	* button, and never by itself.
	*/
	/** The plugin that reaches agents, by the id its manifest gives it. */
	var AGENTS_PLUGIN = "addons.coding-agents";
	/**
	* How often the tree is read while a view is open: on this machine, and on another,
	* where each reading is a few commands that go there and back.
	*/
	var POLL_MS = 2e3;
	var POLL_ELSEWHERE_MS = 5e3;
	/** Why the plugin asks to run git on another machine, as the user is shown it. */
	var ALLOW_REASON = "Git review runs git there to show the repository your terminal is in, and to stage and commit its changes.";
	/** How long after a session reported something the tree is read. */
	var SETTLE_MS = 400;
	/**
	* How many files have their hunks read ahead. Those git knows are read from one patch
	* of them all, so much of it in one go; the rest by a command each, so many at a time.
	*/
	var READ_AHEAD = 300;
	var AT_ONCE = 4;
	var CUT_AT_ONCE = 262144;
	/** How many commits of the history a view is given at a time, and at most. */
	var HISTORY_PAGE = 2e3;
	var HISTORY_MAX = 2e4;
	/** The most of a patch a view is sent. */
	var PATCH_MAX = 921600;
	/** The repository that is followed: its top folder, and its machine where that is another. */
	var root = null;
	/** The repository the user chose, which is kept to until the workspace changes. */
	var pinned = false;
	/**
	* The top folder of the repository each folder is in, or null for a folder git said
	* is in none, by `placeKey`. A folder git could not be asked about is not kept here.
	*/
	var roots = /* @__PURE__ */ new Map();
	var known = [];
	/** The machines where repositories could not be looked for, and why, by machine. */
	var blocked = /* @__PURE__ */ new Map();
	var tree = null;
	var problem = null;
	var stashList = [];
	var review = {
		marks: {},
		notes: []
	};
	var display = DISPLAY_DEFAULT;
	var shown = { kind: "none" };
	var reach = NOBODY;
	var canSend = false;
	var revision = 0;
	var treeRevision = 0;
	var reads = /* @__PURE__ */ new Map();
	var open = 0;
	var poll = null;
	var settle = null;
	var reading = null;
	var again = false;
	var nextNote = 1;
	function fail(code, message) {
		throw new lume.LumeError(code, message);
	}
	function need() {
		if (root === null) fail(FAILURES.noRepository, "No folder here is in a git repository.");
		return root;
	}
	/** The repository's folder, where it is one that this machine's agents can work in. */
	function folderHere(what) {
		const at = need();
		if (at.machine !== void 0) fail(FAILURES.elsewhere, `Agents run on this machine, and this repository is on ${at.label ?? at.machine}: ${what}`);
		return at.root;
	}
	function now() {
		return Math.floor(Date.now() / 1e3);
	}
	/**
	* Where the review of a repository is kept. One on this machine is kept where it
	* always was; one on another machine under a key that names the machine as well.
	*/
	var reviewKey = (of) => of.machine === void 0 ? `review:${of.root}` : `review@${of.machine}:${of.root}`;
	async function loadReview(of) {
		const kept = await lume.kv.get(reviewKey(of));
		return {
			marks: kept?.marks ?? {},
			notes: Array.isArray(kept?.notes) ? kept.notes : [],
			...kept?.shown?.kind === "file" ? { shown: kept.shown } : {}
		};
	}
	function saveReview() {
		if (root === null) return;
		if (shown.kind === "file") review.shown = shown;
		else delete review.shown;
		(Object.keys(review.marks).length === 0 && review.notes.length === 0 && !review.shown ? lume.kv.delete(reviewKey(root)) : lume.kv.set(reviewKey(root), review)).catch((error) => lume.log.warn("the review was not kept", error));
	}
	function snapshot() {
		const hunks = {};
		for (const [key, read] of reads) hunks[key] = read.split.hunks.length;
		return {
			revision,
			tree: treeRevision,
			repository: tree?.repository ?? null,
			problem,
			repositories: known,
			blocked: [...blocked.values()],
			files: tree?.files ?? [],
			stashes: stashList,
			marks: review.marks,
			hunks,
			notes: review.notes,
			sessions: reach.sessions,
			starts: reach.starts,
			jobs: reach.jobs,
			canSend,
			display,
			shown
		};
	}
	/** Whether the button in the top bar counts the changed files: the "notify" setting. */
	var notify = true;
	function readNotify(settings) {
		const value = settings?.["notify"];
		const next = typeof value === "boolean" ? value : true;
		if (next === notify) return;
		notify = next;
		publish();
	}
	lume.settings.onChange(readNotify);
	lume.settings.get().then(readNotify).catch((error) => lume.log.error("the settings could not be read", error));
	/** Tells the open views, and the status item, what there is now. */
	function publish() {
		revision += 1;
		const files = tree?.files ?? [];
		const paths = new Set(files.map((file) => file.path));
		const where = tree?.repository;
		lume.status.set("git", {
			text: where && notify && paths.size > 0 ? String(paths.size) : "",
			tooltip: where ? `${where.name}${where.machineLabel === void 0 ? "" : ` (${where.machineLabel})`} on ${where.branch ?? where.head ?? "no branch"}: ${paths.size === 0 ? "nothing changed" : `${paths.size} changed`}` : "No git repository here"
		}).catch(() => void 0);
		if (open === 0) return;
		const snap = snapshot();
		for (const view of Object.values(VIEWS)) lume.views.post(view, EVENTS.snapshot, snap).catch(() => void 0);
	}
	/** The kinds of failure that say a machine cannot be used now, and not anything of a folder. */
	var MACHINE_KINDS = [
		FAILURES.notAllowed,
		FAILURES.signIn,
		FAILURES.notConnected,
		FAILURES.noGit
	];
	/** Keeps why a folder of another machine could not be looked at, to be shown with its machine. */
	function block(folder, error) {
		const machine = folder.machine;
		if (machine === void 0) return;
		const code = error instanceof lume.LumeError ? String(error.code) : FAILURES.failed;
		const told = error instanceof lume.LumeError ? error.data : null;
		blocked.set(machine, {
			machine,
			label: typeof told?.label === "string" ? told.label : folder.label ?? machine,
			code,
			message: error instanceof Error ? error.message : String(error)
		});
	}
	/**
	* The repository a folder is in, on the folder's machine. What git said is kept; a
	* folder git could not be asked about is not taken to be in no repository, and is
	* asked about again the next time.
	*/
	async function rootFor(folder) {
		const key = placeKey({
			...folder,
			root: tidyPath(folder.root)
		});
		const kept = roots.get(key);
		if (kept !== void 0) return kept === null ? null : knownOf(folder.machine, folder.label, kept);
		let found;
		try {
			found = await rootOf(folder);
		} catch (error) {
			block(folder, error);
			return null;
		}
		if (folder.machine !== void 0) blocked.delete(folder.machine);
		roots.set(key, found);
		return found === null ? null : knownOf(folder.machine, folder.label, found);
	}
	/**
	* The folders the terminals are in, and the workspace's own first: of this machine,
	* and of the other machines sessions are on, where the session's place names one.
	*/
	async function folders() {
		const found = [];
		const machines = /* @__PURE__ */ new Set();
		const workspace = await lume.workspace.root().catch(() => null);
		if (typeof workspace === "string" && workspace !== "") found.push({ root: workspace });
		const sessions = await lume.sessions.list().catch(() => []);
		for (const session of sessions) {
			if (session.exited) continue;
			if (session.place) {
				machines.add(session.place.machine);
				const there = reportedPlace(session.place);
				if (there !== null) found.push(there);
			} else if (session.cwd) found.push({ root: folderOf(session.cwd) });
		}
		return {
			folders: found,
			machines
		};
	}
	/** The repositories the workspace's folders are in, the root folder's first. */
	async function findRepositories() {
		const seen = await folders();
		for (const machine of [...blocked.keys()]) if (!seen.machines.has(machine)) blocked.delete(machine);
		const looked = await Promise.all(seen.folders.map(rootFor));
		const found = [];
		for (const of of looked) if (of !== null && !found.some((one) => samePlace(one, of))) found.push(of);
		return found;
	}
	/** The repository that was last followed, as it was kept: a folder of this machine, or a place. */
	function lastOf(kept) {
		if (typeof kept === "string" && kept !== "") return { root: kept };
		const told = kept ?? {};
		const machine = told["machine"];
		const folder = told["root"];
		if (typeof machine !== "string" || machine === "" || typeof folder !== "string") return null;
		return {
			machine,
			root: folder
		};
	}
	async function use(next) {
		if (next === root || samePlace(next, root)) return;
		root = next;
		tree = null;
		stashList = [];
		reads.clear();
		review = next === null ? {
			marks: {},
			notes: []
		} : await loadReview(next);
		shown = review.shown ?? { kind: "none" };
		treeRevision += 1;
		if (next === null) return;
		const kept = next.machine === void 0 ? next.root : {
			machine: next.machine,
			root: next.root
		};
		lume.kv.set("root", kept).catch(() => void 0);
	}
	async function choose() {
		known = await findRepositories();
		const now = root;
		if (now !== null && (pinned || known.some((one) => samePlace(one, now)))) {
			if (!known.some((one) => samePlace(one, now))) known = [now, ...known];
			return;
		}
		const last = lastOf(await lume.kv.get("root").catch(() => null));
		await use(known.find((one) => samePlace(one, last)) ?? known[0] ?? null);
	}
	function keyOf(file) {
		return markKey(file.path, file.staged);
	}
	function entryOf(path, staged) {
		return tree?.files.find((file) => file.path === path && file.staged === staged);
	}
	/** What is kept of a file's patch, as git wrote it. */
	function readOf(entry, patch, cut) {
		const split = splitPatch(patch);
		const truncated = cut || patch.length > PATCH_MAX;
		return {
			entry,
			split,
			diff: {
				path: entry.path,
				...entry.from === void 0 ? {} : { from: entry.from },
				staged: entry.staged,
				patch: truncated ? "" : patch,
				hunks: split.hunks.map(({ text: _text, ...hunk }) => hunk),
				binary: split.binary || entry.binary,
				truncated
			}
		};
	}
	async function readFile(entry) {
		const ran = await diffOf(need(), entry);
		return readOf(entry, ran.stdout, ran.truncated);
	}
	/** Lets what else waits for the plugin's code have its turn. */
	function pause() {
		return new Promise((resolve) => {
			lume.timers.setTimeout(() => resolve(), 0);
		});
	}
	/**
	* Reads the hunks of the files git knows from one patch of all that is staged, or of
	* all that is not, in place of a command for each file.
	*/
	async function readTogether(waiting, of) {
		for (const staged of [false, true]) {
			const wanted = waiting.filter((file) => !file.untracked && file.staged === staged);
			if (wanted.length < 2) continue;
			let parts;
			try {
				const ran = await diffOfAll(need(), staged);
				parts = splitFiles(ran.stdout, ran.truncated);
			} catch {
				continue;
			}
			let cut = 0;
			for (const entry of wanted) {
				if (of !== treeRevision) return;
				const patch = parts.get(entry.path);
				if (patch === void 0) continue;
				reads.set(keyOf(entry), readOf(entry, patch, false));
				cut += patch.length;
				if (cut >= CUT_AT_ONCE) {
					cut = 0;
					await pause();
				}
			}
		}
	}
	/** Takes away the marks of hunks and files that are not there any more. */
	function pruneMarks() {
		let changed = false;
		const present = new Set((tree?.files ?? []).map(keyOf));
		for (const key of Object.keys(review.marks)) {
			const read = reads.get(key);
			if (!present.has(key)) {
				delete review.marks[key];
				changed = true;
			} else if (read) {
				const keys = new Set(read.split.hunks.map((hunk) => hunk.key));
				const marks = review.marks[key] ?? {};
				for (const hunk of Object.keys(marks)) if (!keys.has(hunk)) {
					delete marks[hunk];
					changed = true;
				}
				if (Object.keys(marks).length === 0) delete review.marks[key];
			}
		}
		return changed;
	}
	/** Reads the hunks of the files that were not read yet, a few at a time. */
	async function readAhead(of) {
		let waiting = (tree?.files ?? []).filter((file) => !reads.has(keyOf(file))).slice(0, READ_AHEAD);
		if (waiting.length === 0) return;
		const before = waiting.length;
		await readTogether(waiting, of);
		if (of !== treeRevision) return;
		waiting = waiting.filter((file) => !reads.has(keyOf(file)));
		if (waiting.length > 0 && waiting.length < before) publish();
		let at = 0;
		const worker = async () => {
			while (at < waiting.length && of === treeRevision) {
				const entry = waiting[at++];
				if (!entry) break;
				try {
					const read = await readFile(entry);
					if (of === treeRevision) reads.set(keyOf(entry), read);
				} catch {}
			}
		};
		await Promise.all(Array.from({ length: AT_ONCE }, worker));
		if (of !== treeRevision) return;
		if (pruneMarks()) saveReview();
		publish();
	}
	async function readNow(force) {
		try {
			if (root === null) await choose();
			if (root === null) {
				const before = JSON.stringify(problem);
				const [why] = blocked.values();
				problem = why ? {
					code: why.code,
					message: why.message,
					machine: why.machine,
					label: why.label
				} : {
					code: FAILURES.noRepository,
					message: "No folder here is in a git repository."
				};
				tree = null;
				if (JSON.stringify(problem) !== before) publish();
				return;
			}
			const read = await readTree(root, tree);
			const changed = tree === null || read.print !== tree.print;
			tree = read;
			problem = null;
			if (root.machine !== void 0) blocked.delete(root.machine);
			if (changed || force) {
				treeRevision += 1;
				reads.clear();
				stashList = await stashes(root).catch(() => stashList);
				readAhead(treeRevision);
			} else if (shown.kind === "file") {
				const entry = entryOf(shown.path, shown.staged);
				const before = entry && reads.get(keyOf(entry));
				if (entry && before) {
					const after = await readFile(entry);
					if (after.diff.patch !== before.diff.patch) {
						reads.set(keyOf(entry), after);
						treeRevision += 1;
					} else return;
				} else return;
			} else return;
		} catch (error) {
			const code = error instanceof lume.LumeError ? String(error.code) : "failed";
			const message = error instanceof Error ? error.message : String(error);
			if (problem?.message === message) return;
			const told = error instanceof lume.LumeError ? error.data : null;
			problem = {
				code,
				message,
				...root?.machine !== void 0 && (MACHINE_KINDS.includes(code) || code === FAILURES.folderGone) ? {
					machine: root.machine,
					label: typeof told?.label === "string" ? told.label : root.label ?? root.machine
				} : {}
			};
			if (code === FAILURES.noGit || code === FAILURES.folderGone || /not a git repository/i.test(message)) {
				roots.clear();
				tree = null;
			}
			if (MACHINE_KINDS.includes(code)) tree = null;
		}
		if (shown.kind === "file" && !entryOf(shown.path, shown.staged)) {
			const other = tree?.files.find((file) => shown.kind === "file" && file.path === shown.path);
			shown = other ? {
				kind: "file",
				path: other.path,
				staged: other.staged
			} : { kind: "none" };
		}
		if (pruneMarks()) saveReview();
		publish();
	}
	/** Reads the tree, one reading at a time; a reading asked for meanwhile follows. */
	function refresh(force = false) {
		if (reading) {
			again = again || force;
			return reading;
		}
		reading = readNow(force).finally(() => {
			reading = null;
			if (again) {
				again = false;
				refresh(true);
			}
		});
		return reading;
	}
	/** After something was changed with git: everything is read again. */
	async function changed() {
		if (reading) await reading;
		await refresh(true);
		return snapshot();
	}
	async function findAgents() {
		try {
			reach = fromTargets(await lume.services.call(AGENTS_PLUGIN, "targets"));
			canSend = true;
			return;
		} catch (error) {
			if (!(error instanceof lume.LumeError) || error.code !== "not_found") {
				reach = NOBODY;
				canSend = false;
				return;
			}
		}
		try {
			reach = fromList(await lume.services.call(AGENTS_PLUGIN, "list"));
			canSend = true;
		} catch {
			reach = NOBODY;
			canSend = false;
		}
	}
	/** How long the user may take over a send before it is given up on. */
	var SEND_WAIT_MS = 9e5;
	/**
	* Has the agents plugin say `text` to an agent: typed into the session that is named,
	* or as the first message of a new one in this repository's folder. The user may be
	* shown the text first and take their time, so the send is started and then asked
	* after until it went or was turned down.
	*/
	async function sendToAgent(to, text) {
		const started = to.kind === "session" ? await lume.services.call(AGENTS_PLUGIN, "send", {
			pane: to.pane,
			text
		}) : await lume.services.call(AGENTS_PLUGIN, "start", {
			...to.profile === void 0 ? {} : { profile: to.profile },
			...to.agent === void 0 ? {} : { agent: to.agent },
			...to.profile === void 0 && to.agent === void 0 ? { job: "review" } : {},
			cwd: folderHere("a new agent session cannot be started for it."),
			text
		});
		const until = Date.now() + SEND_WAIT_MS;
		while (Date.now() < until) {
			const outcome = await lume.services.call(AGENTS_PLUGIN, "outcome", { ticket: started.ticket });
			if (outcome.state === "sent") return;
			if (outcome.state === "declined") fail(FAILURES.declined, "Nothing was sent.");
			if (outcome.state !== "waiting") fail(FAILURES.failed, outcome.message ?? "The review could not be sent.");
		}
		fail(FAILURES.failed, "Nobody answered whether to send the review.");
	}
	var agents = (name, args) => lume.services.call(AGENTS_PLUGIN, name, args);
	/** The drafts being written, by the ticket the view asked with. */
	var drafts = /* @__PURE__ */ new Map();
	/** The drafts that were stopped before they were under way. */
	var stoppedEarly = /* @__PURE__ */ new Set();
	var draftKey = (from, ticket) => `${from.instance}:${ticket}`;
	/**
	* Has the profile chosen for a kind of work answer `prompt`, telling the view that
	* asked each piece as it comes. A draft the user stops gives what had come by then.
	*/
	async function draft(job, prompt, cwd, ticket, from) {
		const key = draftKey(from, ticket);
		const held = { stopped: stoppedEarly.delete(key) };
		drafts.set(key, held);
		try {
			return await runJob(agents, job, prompt, cwd, {
				onTicket: (run) => {
					held.run = run;
				},
				onText: (text) => {
					const piece = {
						ticket,
						text
					};
					lume.views.post(from.instance, EVENTS.draft, piece).catch(() => void 0);
				},
				cancelled: () => held.stopped
			});
		} catch (error) {
			if (error instanceof JobFailure) throw new lume.LumeError(error.code, error.message, error.data ?? null);
			throw error;
		} finally {
			drafts.delete(key);
		}
	}
	/** Where the repository is kept, read from the address of `origin`. */
	async function remoteOf(where) {
		const address = await remoteAddress(where).catch(() => null);
		return address === null ? null : parseRemote(address);
	}
	/** The branch here and the one a pull request from it would merge into. */
	async function pullEnds(where) {
		const branch = tree?.repository.branch;
		if (!branch) fail(FAILURES.failed, "There is no branch checked out to make a pull request from.");
		const base = await baseOf(where);
		if (base === null) fail(FAILURES.failed, "There is no main or master branch to make a pull request into.");
		if (base.name === branch) fail(FAILURES.failed, `This is ${branch} itself: a pull request is made from another branch.`);
		return {
			branch,
			base
		};
	}
	async function rejected() {
		const reverts = [];
		for (const [key, marks] of Object.entries(review.marks)) {
			const keys = Object.keys(marks).filter((hunk) => marks[hunk] === "rejected");
			if (keys.length === 0) continue;
			const entry = (tree?.files ?? []).find((file) => keyOf(file) === key);
			if (!entry) continue;
			const read = reads.get(key) ?? await readFile(entry);
			const patch = patchOf(read.split, new Set(keys));
			if (patch !== null) reverts.push({
				read,
				keys,
				patch
			});
		}
		return reverts;
	}
	async function revert(reverts) {
		const where = need();
		const args = (one, check) => [
			"apply",
			"-R",
			...one.read.entry.staged ? ["--index"] : [],
			...check ? ["--check"] : [],
			"--whitespace=nowarn",
			"-"
		];
		for (const one of reverts) await git(where, args(one, true), {
			stdin: one.patch,
			failure: FAILURES.patchRejected
		});
		for (const one of reverts) {
			await git(where, args(one, false), {
				stdin: one.patch,
				failure: FAILURES.patchRejected
			});
			const key = keyOf(one.read.entry);
			const marks = review.marks[key];
			if (marks) {
				for (const hunk of one.keys) delete marks[hunk];
				if (Object.keys(marks).length === 0) delete review.marks[key];
			}
		}
		saveReview();
	}
	/** Asks whether to revert the rejected hunks, and does it. Says how many were. */
	async function applyReview() {
		const reverts = await rejected();
		const hunks = reverts.reduce((sum, one) => sum + one.keys.length, 0);
		if (hunks === 0) return 0;
		const gone = reverts.filter((one) => one.read.entry.untracked && one.keys.length === one.read.split.hunks.length);
		const files = reverts.length;
		const message = `${hunks} rejected ${hunks === 1 ? "change" : "changes"} in ${files} ${files === 1 ? "file" : "files"} will be reverted in the working tree. This cannot be undone.` + (gone.length > 0 ? ` ${gone.length === 1 ? "One new file" : `${gone.length} new files`} will be deleted: ${gone.map((one) => one.read.entry.path).slice(0, 5).join(", ")}.` : "");
		if (!await lume.ui.confirm("Revert rejected changes?", message.slice(0, 1e3), {
			confirm: "Revert",
			danger: true
		})) fail(FAILURES.declined, "Nothing was reverted.");
		await revert(reverts);
		return hunks;
	}
	function machineArg(args) {
		const machine = args?.machine;
		if (typeof machine !== "string" || machine === "") fail("invalid", "A machine is named.");
		return machine;
	}
	/** What to call a machine, by what was last heard of it. */
	function machineLabel(machine) {
		return blocked.get(machine)?.label ?? known.find((one) => one.machine === machine)?.label ?? (root?.machine === machine ? root.label : void 0) ?? machine;
	}
	/** After the user allowed a machine or signed in there: its folders are looked at again. */
	async function lookAgain(machine) {
		blocked.delete(machine);
		if (problem?.machine === machine) problem = null;
		known = await findRepositories();
		return changed();
	}
	var handlers = {
		[CALLS.snapshot]: async () => {
			if (tree === null && problem === null) await refresh();
			return snapshot();
		},
		[CALLS.refresh]: async () => {
			roots.clear();
			if (tree === null && !pinned) await use(null);
			known = await findRepositories();
			await findAgents();
			return changed();
		},
		[CALLS.useRepository]: async (args) => {
			const machine = typeof args.machine === "string" && args.machine !== "" ? args.machine : void 0;
			const label = known.find((one) => one.machine !== void 0 && one.machine === machine)?.label;
			const found = await rootFor(knownOf(machine, label, args.root));
			if (found === null) {
				const why = machine === void 0 ? void 0 : blocked.get(machine);
				if (why) fail(why.code, why.message);
				fail(FAILURES.noRepository, `${args.root} is not in a git repository.`);
			}
			pinned = true;
			await use(found);
			if (!known.some((one) => samePlace(one, found))) known = [found, ...known];
			return changed();
		},
		[CALLS.allowMachine]: async (args) => {
			const machine = machineArg(args);
			if (!await lume.machines.allow(machine, ALLOW_REASON)) fail(FAILURES.declined, `Git review was not allowed on ${machineLabel(machine)}.`);
			return lookAgain(machine);
		},
		[CALLS.signIn]: async (args) => {
			const machine = machineArg(args);
			if (!await lume.machines.signIn(machine)) fail(FAILURES.declined, `You did not sign in to ${machineLabel(machine)}.`);
			return lookAgain(machine);
		},
		[CALLS.diff]: async (args) => {
			const where = need();
			if ("commit" in args) {
				const ran = await commitDiffOf(where, args.commit, args.path);
				const split = splitPatch(ran.stdout);
				const truncated = ran.truncated || ran.stdout.length > PATCH_MAX;
				return {
					path: args.path,
					staged: false,
					patch: truncated ? "" : ran.stdout,
					hunks: split.hunks.map(({ text: _text, ...hunk }) => hunk),
					binary: split.binary,
					truncated
				};
			}
			const entry = entryOf(args.path, args.staged);
			if (!entry) fail("not_found", `${args.path} has no such changes any more.`);
			const key = keyOf(entry);
			let read = reads.get(key);
			if (!read) {
				read = await readFile(entry);
				reads.set(key, read);
			}
			return read.diff;
		},
		[CALLS.contents]: async (args) => {
			const where = need();
			if (args.commit !== void 0) return sidesOf((await commitDiffOf(where, args.commit, args.path, true)).stdout);
			const entry = entryOf(args.path, args.staged);
			if (!entry) fail("not_found", `${args.path} has no such changes any more.`);
			const ran = await diffOf(where, entry, true);
			if (ran.truncated) fail("too_large", `${args.path} is too large to show whole.`);
			return sidesOf(ran.stdout);
		},
		[CALLS.show]: async (args, from) => {
			shown = args.shown;
			saveReview();
			publish();
			if (from.view !== VIEWS.review && shown.kind !== "none") await lume.ui.openView(VIEWS.review, { reuse: true });
			return null;
		},
		[CALLS.stage]: async (args) => {
			const where = need();
			if (args.paths === "all") await git(where, ["add", "-A"]);
			else if (args.paths.length > 0) await git(where, [
				"add",
				"-A",
				"--",
				...args.paths
			]);
			return changed();
		},
		[CALLS.unstage]: async (args) => {
			const where = need();
			const paths = args.paths === "all" ? [] : args.paths;
			if (args.paths !== "all" && paths.length === 0) return snapshot();
			if (tree?.repository.head === null) await git(where, [
				"rm",
				"--cached",
				"-r",
				"-q",
				"--",
				...paths.length > 0 ? paths : ["."]
			]);
			else await git(where, [
				"reset",
				"-q",
				"HEAD",
				"--",
				...paths.length > 0 ? paths : ["."]
			]);
			return changed();
		},
		[CALLS.stageHunk]: (args) => hunkToIndex(args, false),
		[CALLS.unstageHunk]: (args) => hunkToIndex(args, true),
		[CALLS.mark]: (args) => {
			const set = (key, hunks) => {
				const marks = review.marks[key] ??= {};
				for (const hunk of hunks) if (args.mark === null) delete marks[hunk];
				else marks[hunk] = args.mark;
				if (Object.keys(marks).length === 0) delete review.marks[key];
			};
			if (args.keys === "all") for (const [key, read] of reads) set(key, read.split.hunks.map((hunk) => hunk.key));
			else if (args.path !== void 0) set(markKey(args.path, args.staged ?? false), args.keys);
			saveReview();
			publish();
			return null;
		},
		[CALLS.note]: (args) => {
			if (args.op === "add") {
				const text = args.note.text.trim();
				if (text === "") fail("invalid", "A note says something.");
				const { to: _to, ...given } = args.note;
				const to = recipientOf(args.note.to);
				const id = `n${Date.now().toString(36)}${nextNote++}`;
				review.notes.push({
					...given,
					text: text.slice(0, 4e3),
					quote: args.note.quote.slice(0, 2e3),
					id,
					...to === void 0 ? {} : { to },
					sent: false,
					resolved: false,
					time: now()
				});
				saveReview();
				publish();
				return { id };
			} else if (args.op === "to") {
				const to = recipientOf(args.to);
				review.notes = review.notes.map((note) => {
					if (note.id !== args.id || note.sent) return note;
					const { to: _was, ...rest } = note;
					return to === void 0 ? rest : {
						...rest,
						to
					};
				});
			} else if (args.op === "delete") review.notes = review.notes.filter((note) => note.id !== args.id);
			else review.notes = review.notes.map((note) => {
				if (note.id !== args.id) return note;
				return args.op === "edit" ? {
					...note,
					text: args.text.trim().slice(0, 4e3),
					kind: args.kind
				} : {
					...note,
					resolved: args.resolved
				};
			});
			saveReview();
			publish();
			return null;
		},
		[CALLS.apply]: async () => {
			const reverted = await applyReview();
			await changed();
			return { reverted };
		},
		[CALLS.send]: async (args) => {
			await findAgents();
			const pending = review.notes.filter((note) => !note.sent && !note.resolved);
			const reverts = await rejected();
			if (pending.length === 0 && reverts.length === 0) fail("invalid", "There is nothing to send: no pending notes and no rejected changes.");
			const grouped = groupNotes(pending, reach, defaultRecipient(root, reach), reverts.length > 0, recipientOf(args?.to));
			if (grouped.groups.length === 0) fail(FAILURES.noAgent, "There is nobody to send the review to: no agent session is open, and no profile is chosen for reviews.");
			const hunks = reverts.map((one) => ({
				path: one.read.entry.path,
				hunks: one.read.split.hunks.filter((hunk) => one.keys.includes(hunk.key))
			}));
			const went = await deliverAll(grouped.groups, (group) => sendToAgent(group.to, reviewText(tree?.repository ?? null, group.notes, group.rejected ? hunks : [])), (error) => error instanceof lume.LumeError && error.code === FAILURES.declined);
			const sentTo = /* @__PURE__ */ new Map();
			for (const one of went) {
				if (one.went !== "sent") continue;
				for (const note of one.group.notes) sentTo.set(note.id, one.group.label);
			}
			if (sentTo.size > 0) {
				review.notes = review.notes.map((note) => {
					const label = sentTo.get(note.id);
					return label === void 0 ? note : {
						...note,
						sent: true,
						sentTo: label
					};
				});
				saveReview();
				publish();
			}
			const delivered = went.filter((one) => one.went === "sent");
			if (delivered.length === 0) {
				const first = went.find((one) => one.went !== "skipped");
				if (first?.went === "declined") fail(FAILURES.declined, "Nothing was sent.");
				fail(FAILURES.failed, first?.why ?? "The review could not be sent.");
			}
			let reverted = 0;
			if (delivered.some((one) => one.group.rejected)) {
				try {
					reverted = await applyReview();
				} catch (error) {
					if (!(error instanceof lume.LumeError) || error.code !== FAILURES.declined) throw error;
				}
				await changed();
			}
			return {
				notes: sentTo.size,
				reverted,
				sent: delivered.map((one) => ({
					label: one.group.label,
					notes: one.group.notes.length
				})),
				unsent: [...went.filter((one) => one.went !== "sent").map((one) => ({
					label: one.group.label,
					notes: one.group.notes.length,
					why: one.why ?? "not sent"
				})), ...grouped.left.length > 0 ? [{
					label: "nobody",
					notes: grouped.left.length,
					why: "nobody to send to"
				}] : []],
				moved: grouped.moved
			};
		},
		[CALLS.askToFix]: async (args) => {
			await findAgents();
			const note = review.notes.find((one) => one.id === args.id);
			if (!note) fail("not_found", "That note is gone.");
			const usual = defaultRecipient(root, reach);
			let to = recipientOf(args.to) ?? note.to ?? usual;
			if (to !== null && !reachable(to, reach)) to = usual;
			if (to === null || !reachable(to, reach)) fail(FAILURES.noAgent, "There is nobody to send the note to: no agent session is open.");
			const label = labelOf(to, reach);
			await sendToAgent(to, noteText(tree?.repository ?? null, note));
			review.notes = review.notes.map((one) => one.id === note.id ? {
				...one,
				to,
				sent: true,
				sentTo: label
			} : one);
			saveReview();
			publish();
			return { label };
		},
		[CALLS.commit]: async (args) => {
			const where = need();
			const message = args.message.trim();
			const staged = (tree?.files ?? []).some((file) => file.staged);
			if (message === "" && !args.amend) fail(FAILURES.nothingToCommit, "Write a message first.");
			if (!staged && !args.amend) fail(FAILURES.nothingToCommit, "Nothing is staged to commit.");
			const how = [
				"commit",
				"-q",
				...args.amend ? ["--amend"] : []
			];
			if (message === "") await git(where, [...how, "--no-edit"]);
			else await git(where, [
				...how,
				"-F",
				"-"
			], { stdin: `${message}\n` });
			if (args.push) await pushNow(where, false);
			return changed();
		},
		[CALLS.undoCommit]: async () => {
			const where = need();
			if (!await lume.ui.confirm("Undo the last commit?", "The commit is taken back and what it changed stays staged. If it was pushed already, the branch here will be behind the one on the server.", { confirm: "Undo commit" })) fail(FAILURES.declined, "The commit was kept.");
			await git(where, [
				"reset",
				"--soft",
				"HEAD~1"
			]);
			return changed();
		},
		[CALLS.push]: async (args) => {
			const where = need();
			if (args.force) {
				if (!await lume.ui.confirm("Force push?", "The branch on the server is replaced by the one here, unless someone pushed to it since you last fetched.", {
					confirm: "Force push",
					danger: true
				})) fail(FAILURES.declined, "Nothing was pushed.");
			}
			await pushNow(where, args.force === true);
			return changed();
		},
		[CALLS.pull]: async () => {
			await git(need(), ["pull", "--ff-only"], { remote: true });
			return changed();
		},
		[CALLS.fetch]: async () => {
			await git(need(), [
				"fetch",
				"--all",
				"--prune",
				"-q"
			], { remote: true });
			return changed();
		},
		[CALLS.branches]: () => branches(need()),
		[CALLS.switchBranch]: async (args) => {
			const where = need();
			if (args.create) await git(where, [
				"switch",
				"-q",
				"-c",
				args.name
			]);
			else if (args.remote) await git(where, [
				"switch",
				"-q",
				"--track",
				args.name
			]);
			else await git(where, [
				"switch",
				"-q",
				args.name
			]);
			return changed();
		},
		[CALLS.stash]: async (args) => {
			const message = args.message?.trim() ?? "";
			await git(need(), [
				"stash",
				"push",
				"-q",
				"--include-untracked",
				...args.staged ? ["--staged"] : [],
				...message === "" ? [] : ["-m", message]
			]);
			return changed();
		},
		[CALLS.stashAct]: async (args) => {
			const where = need();
			const ref = `stash@{${args.index}}`;
			if (args.act === "drop") {
				if (!await lume.ui.confirm("Drop this stash?", "What it holds is thrown away. This cannot be undone.", {
					confirm: "Drop",
					danger: true
				})) fail(FAILURES.declined, "The stash was kept.");
			}
			await git(where, [
				"stash",
				args.act,
				"-q",
				ref
			]);
			return changed();
		},
		[CALLS.history]: async (args, from) => {
			const skip = Math.max(0, Math.floor(args.skip ?? 0));
			const limit = Math.min(Math.max(1, Math.floor(args.limit ?? HISTORY_PAGE)), HISTORY_MAX);
			const child = await historyLog(need(), skip, limit);
			lume.streams.close(child.stdin).catch(() => void 0);
			lume.streams.close(child.stderr).catch(() => void 0);
			lume.process.wait(child.process).catch(() => void 0);
			try {
				return { grant: await lume.streams.grantToView(from.instance, child.stdout) };
			} catch (error) {
				lume.process.kill(child.process).catch(() => void 0);
				throw error;
			}
		},
		[CALLS.commitFiles]: (args) => commitFiles(need(), args.hash),
		[CALLS.setDisplay]: (args) => {
			display = {
				...DISPLAY_DEFAULT,
				...args.display
			};
			lume.kv.set("display", display).catch(() => void 0);
			publish();
			return null;
		},
		[CALLS.draftCommit]: async (args, from) => {
			const cwd = folderHere("an agent cannot write its commit message.");
			const where = need();
			if (!(tree?.files ?? []).some((file) => file.staged)) fail(FAILURES.nothingToCommit, "Stage a change first.");
			const [changes, subjects] = await Promise.all([changesOf(where, ["--cached"]), lastSubjects(where, 8)]);
			const ran = await draft("commit", commitPrompt(changes, subjects), cwd, args.ticket, from);
			return {
				message: tidyMessage(ran.text),
				stopped: ran.stopped
			};
		},
		[CALLS.draftPull]: async (args, from) => {
			const cwd = folderHere("an agent cannot write its pull request.");
			const where = need();
			const { branch, base } = await pullEnds(where);
			if (tree?.repository.upstream === null || (tree?.repository.ahead ?? 0) > 0) {
				await pushNow(where, false);
				await changed();
			}
			const [changes, commits$1, remote] = await Promise.all([
				changesOf(where, commits(`${base.ref}...HEAD`)),
				commitsText(where, commits(`${base.ref}..HEAD`)),
				remoteOf(where)
			]);
			if (changes.patch.trim() === "" && changes.stat.trim() === "") fail(FAILURES.failed, `${branch} has nothing that ${base.name} lacks.`);
			const ran = await draft("pr", pullPrompt(branch, base.name, commits$1, changes), cwd, args.ticket, from);
			return {
				...splitAnswer(ran.text),
				stopped: ran.stopped,
				base: base.name,
				branch,
				canOpen: canOpen(remote)
			};
		},
		[CALLS.cancelDraft]: (args, from) => {
			const key = draftKey(from, String(args.ticket));
			const held = drafts.get(key);
			if (!held) {
				if (stoppedEarly.size > 32) stoppedEarly.clear();
				stoppedEarly.add(key);
				return null;
			}
			held.stopped = true;
			if (held.run !== void 0) agents("result", {
				ticket: held.run,
				after: 0,
				cancel: true
			}).catch(() => void 0);
			return null;
		},
		[CALLS.copy]: async (args) => {
			await lume.clipboard.write(String(args.text ?? ""));
			return null;
		},
		[CALLS.openPull]: async (args) => {
			const where = need();
			const { branch, base } = await pullEnds(where);
			const remote = await remoteOf(where);
			if (!canOpen(remote)) fail(FAILURES.failed, "This repository's remote is not on GitHub.");
			const title = String(args.title ?? "").trim();
			const body = String(args.body ?? "").trim();
			const page = compareUrl(remote, base.name, branch, title, body);
			if (page.carried === "title" && body !== "") await lume.clipboard.write(body);
			if (page.carried === "none" && `${title}${body}` !== "") await lume.clipboard.write(body === "" ? title : `${title}\n\n${body}`);
			await lume.commands.execute("lume.app.open", { uri: page.url });
			return { carried: page.carried };
		}
	};
	async function pushNow(where, force) {
		const branch = tree?.repository.branch;
		if (!branch) fail(FAILURES.failed, "There is no branch checked out to push.");
		const args = [
			"push",
			"-q",
			...force ? ["--force-with-lease"] : []
		];
		if (tree?.repository.upstream === null) args.push("-u", "origin", branch);
		await git(where, args, { remote: true });
	}
	/** Stages some hunks of a file, or takes them out of what is staged. */
	async function hunkToIndex(args, out) {
		const where = need();
		const entry = entryOf(args.path, args.staged);
		if (!entry) fail("not_found", `${args.path} has no such changes any more.`);
		if (entry.untracked) {
			await git(where, [
				"add",
				"--",
				entry.path
			]);
			return changed();
		}
		const patch = patchOf((reads.get(keyOf(entry)) ?? await readFile(entry)).split, new Set(args.keys));
		if (patch === null) fail("not_found", "Those changes are not there any more.");
		await git(where, [
			"apply",
			"--cached",
			...out ? ["-R"] : [],
			"--whitespace=nowarn",
			"-"
		], {
			stdin: patch,
			failure: FAILURES.patchRejected
		});
		return changed();
	}
	for (const [name, handler] of Object.entries(handlers)) {
		const plain = handler;
		if (!SLOW.includes(name)) {
			lume.views.handle(name, plain);
			continue;
		}
		lume.views.handle(name, (args, from) => {
			const ticket = String(args?.ticket ?? "");
			const tell = (outcome) => {
				lume.views.post(from.instance, EVENTS.outcome, outcome).catch(() => void 0);
			};
			Promise.resolve().then(() => plain(args, from)).then((answer) => tell({
				ticket,
				ok: true,
				answer: answer ?? null
			}), (error) => tell({
				ticket,
				ok: false,
				code: error instanceof lume.LumeError ? String(error.code) : "failed",
				message: error instanceof Error ? error.message : String(error),
				data: error instanceof lume.LumeError ? error.data : null
			}));
			return { started: true };
		});
	}
	/** How many readings of the tree go by between looks for agents. */
	var AGENTS_EVERY = 5;
	var ticks = 0;
	function tick() {
		ticks += 1;
		if (ticks % AGENTS_EVERY === 0) {
			const before = JSON.stringify([canSend, reach]);
			findAgents().then(() => {
				if (JSON.stringify([canSend, reach]) !== before) publish();
			});
		}
		refresh();
	}
	/** How long to the next reading: longer for a repository on another machine. */
	function period() {
		return root?.machine === void 0 ? POLL_MS : POLL_ELSEWHERE_MS;
	}
	function following() {
		if (open > 0 && poll === null) poll = lume.timers.setTimeout(() => {
			poll = null;
			tick();
			following();
		}, period());
		else if (open === 0 && poll !== null) {
			lume.timers.clearTimeout(poll);
			poll = null;
		}
	}
	lume.views.onOpen(() => {
		open += 1;
		following();
		findAgents().then(() => refresh());
	});
	lume.views.onClose(() => {
		open = Math.max(0, open - 1);
		following();
	});
	/** A terminal did something: what it did may have changed the tree. */
	function soon() {
		if (settle !== null) lume.timers.clearTimeout(settle);
		settle = lume.timers.setTimeout(() => {
			settle = null;
			refresh();
		}, SETTLE_MS);
	}
	/** Where each session was last said to be, so that a place said again is not news. */
	var placeOfSession = /* @__PURE__ */ new Map();
	/** A terminal went into a folder: the repository it is in is the one that is followed. */
	function follow(folder) {
		rootFor(folder).then(async (found) => {
			if (found === null) {
				if (folder.machine !== void 0 && blocked.has(folder.machine)) publish();
				return;
			}
			if (!known.some((one) => samePlace(one, found))) known = [...known, found];
			if (!pinned && !samePlace(found, root)) {
				await use(found);
				await refresh(true);
			}
		});
	}
	lume.sessions.onEvent((report) => {
		let moved = false;
		if (report.kind === "cwd") {
			const folder = reportedFolder(report.details);
			if (folder !== null) {
				placeOfSession.delete(report.session);
				follow({ root: folder });
				moved = true;
			}
		} else if (report.kind === "place") {
			const there = reportedPlace(report.details);
			const key = there === null ? "" : placeKey(there);
			if (there !== null && placeOfSession.get(report.session) !== key) {
				placeOfSession.set(report.session, key);
				follow(there);
				moved = true;
			}
		} else if (report.kind === "exit") placeOfSession.delete(report.session);
		if (moved || report.kind === "command_finished") soon();
	});
	lume.workspace.onChange(() => {
		pinned = false;
		roots.clear();
		blocked.clear();
		root = null;
		tree = null;
		refresh(true);
	});
	lume.commands.register("open", async () => {
		await lume.ui.openView(VIEWS.review, { reuse: true });
	});
	lume.commands.register("refresh", async () => {
		await refresh(true);
	});
	lume.commands.register("cli-review", async (args) => await reviewVerb(agents, args));
	(async () => {
		const kept = await lume.kv.get("display").catch(() => null);
		if (kept && typeof kept === "object") display = {
			...DISPLAY_DEFAULT,
			...kept
		};
		await refresh();
	})();
})();

//# sourceMappingURL=host.js.map