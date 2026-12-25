import { expect, test } from "bun:test";
import type { ExtensionSessionQuery } from "@pstdio/sdk/extensions";
import { plannerStorage } from "../data/planner-storage.fixture";

import { makeCommandArgs } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { listTicketFilesTreeCommand } from "./ticket-files";

test("ticket navigation reads only its anchored session history", async () => {
  const storage = plannerStorage();
  const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Scoped history" } }));
  const queries: ExtensionSessionQuery[] = [];
  await listTicketFilesTreeCommand.run(
    ...makeCommandArgs({
      storage,
      params: { renderer: { rendererId: "ticket-files", resource: { type: "ticket", id: ticket.id } } },
      overrides: {
        sessions: {
          query: async (query) => {
            queries.push(query ?? {});
            return { items: [], nextCursor: null };
          },
        },
      },
    }),
  );
  expect(queries).toEqual([
    {
      anchor: { type: "ticket", id: ticket.id, projectId: "proj-1", extensionId: "pstdio.planner" },
      includeWorkspaceAnchors: true,
      includeArchived: true,
      orderBy: "lastActivity",
      limit: 100,
      cursor: undefined,
    },
  ]);
});
