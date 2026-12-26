import { expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { ticketPlanningAttributes } from "../milestones/attributes";
import { buildTicketAttributes } from "./mappers";
import { DEFAULT_STATUSES, seedDefaultTags } from "./seed";
import { ticketViewFields } from "./ticket-view-fields";

test("the board and ticket queries agree on field kinds, filter choices and order", async () => {
  const tags = await seedDefaultTags(createMemoryStorage());
  const deadlines = [
    { id: "first", date: "2026-03-02", name: "Ship" },
    { id: "second", date: "2026-03-09" },
  ];
  const attributes = [...buildTicketAttributes(DEFAULT_STATUSES, tags), ...ticketPlanningAttributes(deadlines)];
  const fields = ticketViewFields(DEFAULT_STATUSES, tags, deadlines, {}, new Set());
  expect(Object.keys(fields)).toEqual([
    "title",
    "parentId",
    ...attributes.filter(({ id }) => id !== "workspace").map(({ id }) => id),
  ]);
  expect(fields.id.field).toBe("breadcrumb");
  for (const { id, type } of attributes) {
    if (id === "workspace") continue;
    expect(fields[id].kind).toBe(type.kind);
    if ("options" in type)
      expect(fields[id].options).toEqual(
        type.options.map(({ value, label }) => ({
          value,
          label: typeof label === "string" ? label : (label.default ?? label.$l10n),
        })),
      );
  }
});
