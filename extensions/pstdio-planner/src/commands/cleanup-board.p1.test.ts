import { expect, test } from "bun:test";
import { plannerStorage } from "../data/planner-storage.fixture";

import { saveOwnedTemplate } from "../data/template-store";
import { cleanupBoardCommand } from "./cleanup-board";
import { createSessionResource, makeCommandContext } from "./command-context.fixture";

test("starts project cleanup with the selected model and editable prompt, without a ticket anchor", async () => {
  const sessions: unknown[] = [];
  const navigations: unknown[] = [];
  const session = createSessionResource();
  const ctx = makeCommandContext({
    storage: plannerStorage(),
    params: {},
    overrides: {
      resource: { type: "ticket", id: "unrelated-ticket" },
      navigation: {
        open: (target) => {
          navigations.push(target);
        },
      },
      sessions: {
        create: async (input) => {
          sessions.push(input);
          return session;
        },
      },
    },
  });
  await saveOwnedTemplate(ctx, { name: "cleanup-board", type: "prompt", content: "Project cleanup override" });
  expect(await cleanupBoardCommand.run(ctx, { agent: { harnessId: "codex", model: "selected-model" } })).toEqual(
    session,
  );
  expect(sessions).toEqual([
    {
      title: "Cleanup board",
      harness: { harnessId: "codex", model: "selected-model" },
      prompt: "Project cleanup override",
    },
  ]);
  expect(navigations).toEqual([
    expect.objectContaining({
      kind: "panel",
      resource: expect.objectContaining({ type: "session", id: session.id }),
    }),
  ]);
});
