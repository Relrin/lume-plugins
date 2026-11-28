import { expect, it } from "vitest";

import { EVENTS, type Snapshot } from "../src/shared.ts";
import { installLume, settle } from "./support/lume.ts";

it("tells a sidebar that was open before the code started", async () => {
  const fake = installLume();
  fake.workspaces = [{ name: "acme", open: true, holds: true, current: true }];
  fake.instances = [{ instance: "i1", view: "sidebar", place: "panel" }];
  await import("../src/host.ts");
  await settle(30);
  fake.tell("focus", { pane: "p9", workspace: "acme" });
  await settle(30);
  const sent = fake.posts.filter((post) => post.event === EVENTS.snapshot).map((post) => post.payload as Snapshot);
  expect(sent.at(-1)?.focus).toEqual({ pane: "p9", workspace: "acme" });
});
