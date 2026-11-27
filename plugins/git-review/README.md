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
to paste. The plugin does not make the pull request, has no token and does not use `gh` or
GitHub's API: you make it on that page.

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

## What it may do

| Permission                  | Why                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Run `git`                   | Everything it does to the repository is done by the git on your machine.                                    |
| Run `git` on other machines | The same, for a terminal in WSL, over SSH or on a Rex server, on each machine you allow.                    |
| See the workspace           | To find the repository from the folders the terminals are in, and to read it again when a command finishes. |
| Use Coding agents' services | To send a review, and to have an agent write, where that plugin is installed.                               |
| Change the layout           | To open the page on GitHub where a pull request is made. Nothing else is opened or moved.                   |
| Write the clipboard         | The copy buttons of a pull request, and what its page's address could not carry.                            |

It reads no files itself and connects to nothing: the page on GitHub is opened by your browser. A program such as git can do anything you can,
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
