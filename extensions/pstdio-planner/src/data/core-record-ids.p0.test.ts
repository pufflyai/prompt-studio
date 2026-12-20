import { expect, test } from "bun:test";
import { makeCommandContext } from "../commands/command-context.fixture";
import { plannerStorage } from "./planner-storage.fixture";
import { createTicketStatus } from "./status-operations";
import { createTagOption, createTicketTag } from "./tag-operations";

test("Planner records and nested options use core IDs", async () => {
  const storage = plannerStorage();
  const allocate = storage.records.ids.create;
  const allocated: string[] = [];
  storage.records.ids.create = () => {
    const id = allocate();
    allocated.push(id);
    return id;
  };
  const ctx = makeCommandContext({ storage, params: {} });
  const input = { storage, resources: ctx.resources };
  const status = await createTicketStatus({ ...input, name: "Review" });
  const tag = await createTicketTag({ ...input, name: "Area" });
  const option = await createTagOption({ ...input, tagId: tag.id, name: "Cloud" });
  expect(allocated).toEqual(expect.arrayContaining([status.id, tag.id, option.id]));
  expect(new Set([status.id, tag.id, option.id]).size).toBe(3);
});
