# Git review

Review, stage and commit the changes of the repository you are working in, without leaving Lume.

- A **GitHub** button in the top bar opens the review. While the **Notifications** setting is on
  (the default), it counts the files that changed in a small mark on its corner.
- The **Review** opens in a pane: the diff of one file, stacked or side by side, coloured as code.
  Accept or reject each change, and leave notes on lines.
- The **Changes** panel sits beside it: the changed files as a tree or a list, staged and not; the
  stashes; the history with its graph; and the box a commit is made from.

It is a plugin like any other. Lume has no git of its own, and nothing here is needed to use Lume
with another git client.

## What it does

| In the Review          |                                                                                                                |
| ---------------------- | -------------------------------------------------------------------------------------------------------------- |
| Accept, Reject         | Marks a change. Nothing in your files changes yet. **Undo** takes the mark back.                               |
| Accept all, Reject all | The same for every change of the file.                                                                         |
| `+` on a line          | Leaves a note for an agent: a change to make, a question, or a nit.                                            |
| N lines                | Shows the lines hidden above a change.                                                                         |
| Display options        | Stacked or split, how changes are marked, word or character highlights, line backgrounds, wrapping.            |
| Send review            | Sends the pending notes and the list of rejected changes to a coding agent, then reverts the rejected changes. |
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

## Which repository

The one the workspace's root folder is in, or the one a terminal is in. When you `cd` into another
repository in a terminal whose shell tells Lume where it is, the plugin follows you there. The
branch button lists the other repositories it knows.

## Notes for agents

Sending needs the **Coding agents** plugin (`plugins/coding-agents`), which finds the terminals
that run an agent and types into them. It is optional: without it notes are kept with the review
and **Apply** reverts what was rejected. With it, Lume shows you the exact text before anything is
typed into a terminal.

## What it may do

| Permission                  | Why                                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Run `git`                   | Everything it does to the repository is done by the git on your machine.                                    |
| See the workspace           | To find the repository from the folders the terminals are in, and to read it again when a command finishes. |
| Use Coding agents' services | To send a review, where that plugin is installed.                                                           |

It reads no files itself and connects to nothing. A program such as git can do anything you can,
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
  prints, `review.ts` writes what an agent is sent.
- `src/view/`: both views. `Review.tsx` and `Diff.tsx` are the review, `Changes.tsx` and
  `History.tsx` the panel, `model.ts` what they work out before drawing.
- `src/shared.ts`: the calls, the events, the shapes and the plugin's own kinds of failure.
- `ui/`: the two pages, which name the built script and stylesheet.

The plugin defines its own failures (`git.failed`, `git.patch-rejected`, `git.no-repository` and
the rest, in `src/shared.ts`); Lume carries them to the views as they are.

Diffs are drawn by [`@pierre/diffs`](https://diffs.com) and coloured by Shiki, both bundled into
`dist/review.js` with a chosen set of languages (`src/view/langs.ts`). See `NOTICE`.
