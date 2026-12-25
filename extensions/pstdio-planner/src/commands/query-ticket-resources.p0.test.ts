import { expect, setSystemTime, spyOn, test } from "bun:test";
import { plannerStorage } from "../data/planner-storage.fixture";

import { archiveTicketCommand } from "./archive-ticket";
import { makeCommandArgs, makeCommandContext } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { queryTicketResources } from "./query-ticket-resources";

test.each(["", "t-1 Active", "1 Act", "Active", "T-1"])("ticket search lists active tickets for %s", async (query) => {
  const storage = plannerStorage();
  if (query === "1 Act")
    for (let index = 0; index < 10; index++)
      await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Not Active" } }));
  await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Active" } }));
  const archived = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Archived" } }));
  await archiveTicketCommand.run(
    ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: archived.id } } }),
  );

  const ctx = makeCommandContext({ storage, params: {} });
  const result = await queryTicketResources(ctx, {
    query,
    providerId: "tickets",
    limit: 1,
    renderer: { rendererId: "tickets" },
  });

  expect(result.items.map((item) => item.label)).toEqual([`${query === "1 Act" ? "T-11" : "T-1"} Active`]);
});

test("an exact shorthand precedes title matches even on a one-result page", async () => {
  const storage = plannerStorage();
  for (const title of ["T-2 in title", "Referenced ticket", "Another T-2 match"])
    await createTicketCommand.run(...makeCommandArgs({ storage, params: { title } }));
  const ctx = makeCommandContext({ storage, params: {} });
  const input = { query: "T-2", providerId: "tickets", limit: 1, renderer: { rendererId: "tickets" } };
  const result = await queryTicketResources(ctx, input);
  expect(result.items.map((item) => item.label)).toEqual(["T-2 Referenced ticket"]);
  expect(result.nextCursor).toBeString();
  const second = await queryTicketResources(ctx, { ...input, cursor: result.nextCursor });
  expect(second.items.map((item) => item.label)).toEqual(["T-1 T-2 in title"]);
  expect(second.nextCursor).toBeString();
  const third = await queryTicketResources(ctx, { ...input, cursor: second.nextCursor });
  expect(third.items.map((item) => item.label)).toEqual(["T-3 Another T-2 match"]);
  expect(third.nextCursor).toBeUndefined();
});

test("suggestions preserve the parent path without reading board badges", async () => {
  const storage = plannerStorage();
  const parent = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Parent" } }));
  await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Child", parentId: parent.id } }));
  const ctx = makeCommandContext({ storage, params: {} });
  const result = await queryTicketResources(ctx, {
    query: "child",
    providerId: "tickets",
    limit: 25,
    renderer: { rendererId: "tickets" },
  });
  expect(result.items[0]?.target).toMatchObject({
    resource: { shorthand: "T-2", label: "T-2 Child", projectId: ctx.projectId },
    parent: { resource: { id: parent.id, shorthand: "T-1" } },
  });
});

test("a later bounded page continues the list without repeating the previous matches", async () => {
  const storage = plannerStorage();
  for (const title of ["Plan first", "Plan second", "Plan third"])
    await createTicketCommand.run(...makeCommandArgs({ storage, params: { title } }));
  const ctx = makeCommandContext({ storage, params: {} });
  const input = { query: "Plan", providerId: "tickets", limit: 2, renderer: { rendererId: "tickets" } };
  const page = await queryTicketResources(ctx, input);
  expect(page.items).toHaveLength(2);
  expect(page.nextCursor).toBeString();
  const last = await queryTicketResources(ctx, { ...input, cursor: page.nextCursor });
  expect(last.items.map((item) => item.label)).toEqual(["T-3 Plan third"]);
  expect(last.nextCursor).toBeUndefined();
});

test("empty ticket suggestions prefer recent updates over board position", async () => {
  const storage = plannerStorage();
  await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Older" } }));
  try {
    setSystemTime(Date.now() + 1_000);
    await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Newer" } }));
  } finally {
    setSystemTime();
  }
  const reads = spyOn(storage.records.readModels, "project");
  const selects = spyOn(storage.records.readModels, "select");
  const result = await queryTicketResources(makeCommandContext({ storage, params: {} }), {
    query: "",
    providerId: "tickets",
    limit: 1,
    renderer: { rendererId: "tickets" },
  });
  expect(result.items.map((item) => item.label)).toEqual(["T-2 Newer"]);
  expect(selects.mock.calls.some(([input]) => input.plan === "recent")).toBe(true);
  const page = reads.mock.calls.find(([input]) => input.fields?.includes("title"))?.[0];
  expect(page?.limit).toBe(1);
  expect(page?.fields).toEqual(["logical", "title", "parentId"]);
});

test("a one-result search batches potential number matches and stops at the last match", async () => {
  const storage = plannerStorage();
  for (const title of ["Unrelated", "Another", "Needle", "Still unrelated"])
    await createTicketCommand.run(...makeCommandArgs({ storage, params: { title } }));
  const ctx = makeCommandContext({ storage, params: {} });
  const identities = spyOn(ctx.resources, "identityMany");
  const result = await queryTicketResources(ctx, {
    query: "needle",
    providerId: "tickets",
    limit: 1,
    renderer: { rendererId: "tickets" },
  });
  expect(result.items.map((item) => item.label)).toEqual(["T-3 Needle"]);
  expect(result.nextCursor).toBeUndefined();
  expect(identities.mock.calls.length).toBe(1);
});
