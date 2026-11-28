# Git review

Review, stage and commit the changes of the repository you are working in, without leaving Lume.

- A **GitHub** button in the top bar opens the review. While the **Notifications** setting is on
  (the default), it counts the files that changed in a small mark on its corner. The **Top bar
  button** setting on the plugin's page takes the button away; the review then opens from the
  command palette, **Open the Review**.
- The **Review** opens in a pane: the diff of one file, stacked or side by side, coloured as code.
  Accept or reject each change, and leave notes on lines.
- The **Changes** panel sits beside it: the changed files as a tree or a list, staged and not; the
  stashes; the history with its graph; and the box a commit is made from.

It is a plugin like any other. Lume has no git of its own, and nothing here is needed to use Lume
with another git client.

## Terminals on other machines

A terminal need not be on this machine: one in WSL, on the machine of an SSH profile or on a Rex
server is somewhere else, and so is the repository it is in. The review reads it with the git that
is installed there, and names the machine beside the repository.

- Git is run on a machine only once you allow it. Until then the review says **Not allowed on**
  the machine, with a button that asks you; your yes is kept until you revoke it on the plugin's
  page in the settings. Nothing is asked without your press.
- A machine over SSH that wants a password, or whose key is not known yet, says **Sign in**, with
  a button that has you sign in, in the window.
- It also says when there is no git on that machine, when the repository's folder is gone, and
  when the machine is not connected. None of these is taken to mean there is no repository: it is
  looked for again.
- The repository is read every 5 seconds there, and every 2 seconds here.
- Agents run on this machine. A note can go to an agent's terminal that is on the same machine and
  in the same repository, but no new agent session is started for a repository elsewhere, and no
  commit message or pull request is written for one.

## What it does

| In the Review          |                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Accept, Reject         | Marks a change. Nothing in your files changes yet. **Undo** takes the mark back.                               |
| Accept all, Reject all | The same for every change of the file.                                                                         |
| `+` on a line          | Leaves a note for an agent: a change to make, a question, or a nit. The note says who gets it.                 |
| N lines                | Shows the lines hidden above a change.                                                                         |
| Display options        | Stacked or split, how changes are marked, word or character highlights, line backgrounds, wrapping.            |
| Send review            | Sends each pending note to whom it is for, and the list of rejected changes, then reverts the rejected changes. |
| Apply                  | Reverts the rejected changes without sending anything.                                                         |

**Rejected changes are reverted only when you send or apply the review, and you are asked first.**
A rejected change in a new file that git does not know yet deletes the file; the question says so.

| In the Changes panel    |                                                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| A file's box            | Stages or unstages it. A folder's or a section's box does the same for everything in it.          |
| A file's name           | Shows it in the Review.                                                                           |
| To review               | Shows only the files that still have changes to decide.                                           |
| Stage All / Unstage All | Everything in the list. `Shift+S` and `Shift+U` do the same.                                      |
| Stashes                 | Pop, apply or drop a stash.                                                                       |
| History                 | The commits of every branch. A commit opens to its files; a file shows what the commit did to it. |
| The branch              | Switches branch, or follows another repository of the workspace.                                  |
| Push                    | Push, force push with lease, pull (fast-forward only), fetch.                                     |
| Commit                  | Commit, commit and push, amend, undo the last commit, stash all or only what is staged.           |
| Write message           | Has an agent write the commit message from what is staged. See below.                             |
| Create pull request…    | In the Push menu: pushes the branch and has an agent write a title and a description for it.      |

## By agent session

With the Coding agents add-on, the review knows which agent session changed which file:
a file is a session's when one of its tools changed it, and a subagent's (Claude Code's
tasks, for one) when the tool ran under that subagent. A file several sessions changed is
each of theirs.

- **The card under the files** says how many sessions have changes still to review, and
  which is next. Pressing it, or `]`, lists that session's files alone. While the list is
  one session's, it counts the sessions that wait after it.
- **The session bar**, over the tools, names the session the list is filtered to. **×**
  shows every file again, and the arrows, or `[` and `]`, go to the previous and next
  session with files to review; with none, a press says so. The count beside them is the
  session's place among all that changed files.
- **Once a session's files are all decided**, the panel says so, and offers the next
  session, or every file.
- **Over a diff**, "from {agent} {session}" names the session that made the change, with
  the agent's sign. Pressing it filters the list to that session, and again shows every
  file.

A file git does not know yet has no changes to decide, so it never holds a session back.
In the Sidebar add-on, a finished session shows **Ready for review** while its files wait,
and a check once they are reviewed. While the review is open, pressing it there filters the
review to it.

## Another agent's review

**Ask another agent to review**, in the Review's header, has an agent review the file on show,
the session the list is filtered to, or every change. It runs as a new chat of its own in the
repository's folder, and is given the files, the patch, a focus if you write one, and your
pending notes on those files if you say so. It is told to change nothing.

When its turn ends, what it found is put on the lines as notes of its own, marked
**Finding**, pending like yours: nothing goes anywhere until you send the review. A finding
on a line the diff does not show sits on the diff's first line and says which line it is
about. An answer with no findings Lume can read says so. In the Sidebar add-on the reviewer
shows under the session it reviews, with a spinner while it works and the number of its
findings once it is done. Pressing it then shows the first one. Agents run on this machine
only, so there is no reviewer for a repository on another machine.

## Which repository

The one the workspace's root folder is in, or the one a terminal is in. When you `cd` into another
repository in a terminal whose shell tells Lume where it is, the plugin follows you there. The
branch button lists the other repositories it knows.

## Notes for agents

Sending needs the **Coding agents** plugin (`plugins/coding-agents`), which knows the agent
sessions that are open and can start new ones. It is optional: without it notes are kept with the
review and **Apply** reverts what was rejected.

With it, each note says who gets it. The button in the note's box lists:

- the agent sessions that are open, those in this repository's folder first, whether they run in a
  terminal or as a chat;
- under **Ask someone new**, a new session for each profile and agent that can be started. Such a
  note starts a fresh chat in the repository's folder, with the note as its first message.

A note that names nobody goes to the one agent session in this repository; with none or several, to
a new session with the profile chosen for **Git review** in the Coding agents settings; and
otherwise to the first session there is. The rejected changes go there too.

**Send review** sends each recipient its own notes in one message. Lume shows you the text before
it is typed into a terminal or said in a chat; if you decline one, its notes stay pending and the
rest are not asked about. A note whose session was closed meanwhile goes to the usual recipient.
The arrow beside the button sends everything to one recipient instead.

With an older Coding agents plugin, one that only knows terminals, notes go to terminals as before.

## What agents write

The Coding agents settings have a profile for each of three kinds of work here: **Commit
messages**, **PR descriptions** and **Git review**. Each shows only while its profile is chosen;
set to Off, its button is gone. The agent is given the changes as git shows them (the list of files
whole, the patch up to about 200 KB) and answers in text. Whatever it asks leave for is declined,
so a run changes nothing. That is the agent's promise more than a wall: an agent that does not ask
could still act.

**Write message**, beside the count of staged files, writes the commit message from what is staged
and the last few commits' subjects, for their style. The text comes into the box as it is written.
Press the button again, or `Esc`, to stop and keep what has come. With a message already in the
box you are asked whether to replace it or add below; a replaced message comes back with **Undo**.
Nothing is committed for you.

**Create pull request…** pushes the branch if the server lacks commits of it, then writes a title
and a description from the commits and changes the branch has over the main branch (the one
`origin/HEAD` names, else `main`, else `master`). Both are yours to change. **Copy title** and
**Copy description** put them on the clipboard. For a repository on github.com, **Open on GitHub**
opens the page that compares the two branches, with the title and description filled in where the
page's address can carry them (about 2000 characters); what does not fit is left on the clipboard
to paste. The plugin does not make the pull request and has no token: you make it on that page.

**`lume review`** reviews commits from any terminal and prints what the agent finds:

```sh
lume review main...HEAD            # what the branch adds to main
lume review HEAD~3..               # the last three commits
lume review 1a2b3c4                # one commit
lume review                        # what the branch adds to the one it follows, or else
                                   # what is not committed yet
lume review --profile careful main...HEAD
```

It runs in the folder it is typed in, with the **Git review** profile or the one named. It ends
with 0 when the review is printed, 1 when the agent could not be run (with no profile chosen:
"No profile is set for Git review. Choose one in Coding agents settings."), 2 when the folder is
no repository or the range is none git knows, and 130 when interrupted.

## For other plugins

These services are for a plugin that lists `addons.git-review` under `services.use` (the
Sidebar add-on does):

- **`status`** takes `{places: [{machine?, root}]}`, at most 200 folders, and gives for each
  the state of the repository it is in, or null for a folder in none: its top folder, the
  branch and its commit, the branch it follows, the commits to push (`ahead`) and to pull
  (`behind`), how many files have changes (`dirty`), and its worktrees. Where git can't run on
  the folder's machine it says why (`blocked`), and that machine is not asked again for 30
  seconds. What is read is given again for a second and a half without running git, and the
  worktrees are read again only when the branch moves, or after 30 seconds.
- **`pull`** takes `{places: [{machine?, root, branch}]}` and gives each branch's open pull
  request, `{number, url, state}`, or null. It asks `gh pr view` on the folder's machine, where
  `gh` is installed and signed in, and keeps the answer a minute. A machine without `gh`, or
  signed in to nothing, is not asked again for ten minutes. The **Pull requests** setting
  turns this off.

- **`review.state`** says whether the review is open (its pane or its panel shown), the
  session it is filtered to, and, for each agent session and subagent with changed files, by
  its key (`session#sub` for a subagent), its repository, how many changed files it changed,
  and how many of them are still to review. It covers the repository the review follows, and
  the others the sessions are in.
- **`reviewers`** lists the agents asked to review: what each reviews (`title`, `files`, and
  `source`, the session whose files it reviews, if any), its chat's `pane` and `key`,
  `state` (`work`, `done`, or `failed` for an answer with no findings that could be read),
  how many `findings` it left, and the file of the `first`.
- **`machine.unblock`** takes `{machine, how}`, with `how` either `allow` or `sign-in`: what
  the review's own **Allow** and **Sign in** buttons do. The window asks the user, and the
  machine's folders are looked at again; it fails with `declined` when they say no. It is
  for a press on what `status` gave as `blocked`, whose `code` says which is wanted
  (`git.not-allowed` or `git.sign-in`).
- **`review.open`** takes `{session?, path?}`. It follows the repository of the session,
  filters the list to the session's files (`session: null` shows every file), shows its first
  file still to review (or `path`), and opens the Review and the Changes panel.

The event **`status`** says that the repository the review follows changed, and **`review`**
that how the review stands may have: a mark, the filter, the views, the files, a reviewer. Each carries
only a revision: ask again when you hear it.

## What it may do

| Permission                  | Why                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Run `git`                   | Everything it does to the repository is done by the git on your machine.                                    |
| Run `git` on other machines | The same, for a terminal in WSL, over SSH or on a Rex server, on each machine you allow.                    |
| Run `gh`, here and there    | Only `gh pr view`, to say which pull request a branch has, for the plugins that ask. Off with the setting.  |
| See the workspace           | To find the repository from the folders the terminals are in, and to read it again when a command finishes. |
| Use Coding agents' services | To send a review, and to have an agent write, where that plugin is installed.                               |
| Change the layout           | To open the page on GitHub where a pull request is made. Nothing else is opened or moved.                   |
| Write the clipboard         | The copy buttons of a pull request, and what its page's address could not carry.                            |

It reads no files itself and connects to nothing: the page on GitHub is opened by your browser, and
`gh` asks GitHub as you are signed in to it. A program such as git can do anything you can,
which the install prompt says too.

Reviews (marks and notes) are kept in the plugin's own data, by repository.

## Building

```sh
pnpm install
pnpm --filter @lume-addons/git-review build       # dist/host.js, dist/changes.js, dist/review.js, dist/view.css
pnpm --filter @lume-addons/git-review typecheck
pnpm --filter @lume-addons/git-review test
lume plugin link plugins/git-review                # while working on it
```

- `plugin.toml`: the manifest.
- `src/host.ts`, `src/host/`: the plugin's code. `git.ts` runs git, `patch.ts` reads what it
  prints, `review.ts` writes what an agent is sent, `prompts.ts` what one is asked to write,
  `jobs.ts` runs such a piece of work, `remote.ts` reads where the repository is kept,
  `places.ts` where the terminals are, and `cli.ts` with `range.ts` is `lume review`.
- `src/view/`: both views. `Review.tsx` and `Diff.tsx` are the review, `Changes.tsx`,
  `History.tsx` and `PullRequest.tsx` the panel, `model.ts` what they work out before drawing.
- `src/shared.ts`: the calls, the events, the shapes and the plugin's own kinds of failure.
- `ui/`: the two pages, which name the built script and stylesheet.

The plugin defines its own failures (`git.failed`, `git.patch-rejected`, `git.no-repository` and
the rest, in `src/shared.ts`); Lume carries them to the views as they are.

Diffs are drawn by [`@pierre/diffs`](https://diffs.com) and coloured by Shiki, both bundled into
`dist/review.js` with a chosen set of languages (`src/view/langs.ts`). See `NOTICE`.
