import { expect, test } from "bun:test";
import { makeCommandContext } from "../commands/command-context.fixture";
import { statusesCollection } from "./collections";
import { plannerStorage } from "./planner-storage.fixture";
import { DEFAULT_STATUSES, seedDefaultStatuses } from "./seed";
import { emptyWorkflowStatuses, readCompletedStatusIds } from "./workflow-statuses";

test("an explicitly empty completion selection avoids loading status definitions", async () => {
  const storage = plannerStorage();
  await seedDefaultStatuses(storage);
  const query = storage.records.query;
  const kinds: string[] = [];
  storage.records.query = (input) => {
    kinds.push(input.kind);
    return query(input);
  };
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: { settings: { all: async () => ({ "workflow.statuses": emptyWorkflowStatuses() }) } },
  });

  expect(await readCompletedStatusIds(ctx)).toEqual([]);
  expect(kinds).not.toContain("ticket-statuses");
});

test("reading completion in a new project finishes default status writes", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {}, overrides: { settings: { all: async () => ({}) } } });

  expect(await readCompletedStatusIds(ctx)).toEqual(["done"]);
  for (const status of DEFAULT_STATUSES) expect(await statusesCollection(storage).get(status.id)).toEqual(status);
});

test("completion uses current definitions and ignores removed choices", async () => {
  const storage = plannerStorage();
  const ctx = makeCommandContext({ storage, params: {} });

  expect(await readCompletedStatusIds(ctx)).toEqual(["done"]);
  await statusesCollection(storage).delete("done");
  expect(await readCompletedStatusIds(ctx)).toEqual([]);
});
