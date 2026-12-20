import { expect, test } from "bun:test";
import { plannerStorage } from "../data/planner-storage.fixture";

import { ticketsCollection } from "../data/ticket-context.fixture";

import { archiveArgs } from "./archive-context.fixture";
import { archiveTicketCommand } from "./archive-ticket";
import { makeCommandArgs } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { deleteTicketCommand } from "./delete-ticket";

for (const command of [archiveTicketCommand, deleteTicketCommand]) {
  for (const scenario of ["unused", "disabled", "shared", "default", "unsupported", "missing ticket", "failure"]) {
    test(`${command.id} workspace cleanup: ${scenario}`, async () => {
      const storage = plannerStorage();
      const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Cleanup" } }));
      const other = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Active" } }));
      const deleted: string[] = [];
      const comments: unknown[] = [];
      const anchors = [{ type: "ticket", id: ticket.id, shorthand: ticket.shorthand }];
      if (scenario === "shared") anchors.push({ type: "ticket", id: other.id, shorthand: other.shorthand });
      if (scenario === "missing ticket") anchors.push({ type: "ticket", id: "missing", shorthand: "T-999" });
      const result = await command.run(
        ...(await archiveArgs({
          storage,
          params: {},
          overrides: {
            resource: { type: "ticket", id: ticket.id },
            settings: { get: async () => scenario !== "disabled" },
            workspaces: {
              list: async () => [
                {
                  id: "workspace",
                  anchors_json: anchors,
                  is_default: scenario === "default",
                  provider_capabilities_json: {
                    files: "write",
                    diff: true,
                    merge: true,
                    rebase: true,
                    archive: false,
                    delete: scenario !== "unsupported",
                  },
                },
              ],
              delete: async (id) => {
                deleted.push(id);
                if (scenario === "failure") throw new Error("Cannot delete");
              },
            },
            notify: { toast: async () => {} },
            activity: {
              publish: async (_ref: unknown, comment: unknown) => {
                comments.push(comment);
              },
            } as never,
          },
        })),
      );
      expect(deleted).toEqual(["unused", "missing ticket", "failure"].includes(scenario) ? ["workspace"] : []);
      expect(comments.length).toBe(scenario === "failure" && command === archiveTicketCommand ? 1 : 0);
      if (command === deleteTicketCommand && scenario === "failure")
        expect(result).toMatchObject({ warning: expect.stringContaining("Workspace cleanup failed") });
      const stored = await ticketsCollection(storage).get(ticket.id);
      if (command === archiveTicketCommand) expect(stored?.archived).toBe(true);
      else expect(stored).toBeUndefined();
    });
  }
}
