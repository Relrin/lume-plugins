/**
 * The plugin's code. Lume starts it when one of the plugin's views is shown or its
 * command is run, and runs it apart from the window: it has the `lume` object and
 * nothing else. The views are pages; they reach this code with `host.call`, and it
 * reaches them with `lume.views.post`.
 *
 * Here it keeps one number, which every open view shows and can add to.
 */

import { CALLS, EVENTS, VIEWS } from "./shared.ts";

const KEY = "count";

async function count(): Promise<number> {
  const stored = await lume.kv.get(KEY);
  return typeof stored === "number" ? stored : 0;
}

lume.views.handle(CALLS.count, () => count());

lume.views.handle(CALLS.add, async () => {
  const next = (await count()) + 1;
  await lume.kv.set(KEY, next);
  // Every open view hears of it, the one that asked among them.
  for (const view of VIEWS) await lume.views.post(view, EVENTS.count, next);
  return next;
});

lume.commands.register("open", async () => {
  await lume.ui.openView("main", { reuse: true });
});
