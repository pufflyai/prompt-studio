import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { makeCommandContext } from "../commands/command-context.fixture";
import { readTicketRecords } from "./query-ticket-records";
import { putTicket } from "./ticket-context.fixture";

test("ticket data can be selected without a renderer or a registered view", async () => {
  const storage = createMemoryStorage();
  const ctx = makeCommandContext({ storage, params: {} });
  const createdAt = "2026-04-04T00:00:00Z";
  for (const id of ["a", "b", "c"]) {
    await putTicket(storage, {
      id,
      shorthand: `T-${id}`,
      title: id,
      content: `# ${id}\n\nprivate body`,
      statusId: id === "a" ? "blocked" : "ready",
      tags: { "default-priority": "default-priority-high" },
      archived: false,
      createdAt,
      updatedAt: createdAt,
    });
  }
  const input = {
    select: ["id", "title", "statusId", "tag:default-priority"],
    filter: {
      conjunction: "and" as const,
      rules: [{ attributeId: "status", condition: "is-any-of" as const, value: ["ready"] }],
    },
    sorts: [{ attributeId: "title", direction: "desc" as const }],
    page: { offset: 0, limit: 1, fields: ["title", "status"], search: "" },
  };
  const { records, page } = await readTicketRecords(ctx, input);
  expect(records.map(({ fields }) => fields)).toEqual([
    { id: "c", title: "c", statusId: "ready", "tag:default-priority": "default-priority-high" },
  ]);
  expect(page.filteredTotal).toBe(2);
  expect(page.cursor).toBeString();
  const next = await readTicketRecords(ctx, {
    ...input,
    page: { ...input.page, offset: 1, cursor: page.cursor ?? undefined, revision: page.revision },
  });
  expect(next.records[0].fields.id).toBe("b");
});
