import { expect, test } from "bun:test";
import { putTag } from "./../data/collections";
import { plannerStorage } from "../data/planner-storage.fixture";

import { putTicket } from "../data/ticket-context.fixture";
import { makeCommandContext } from "./command-context.fixture";
import { listTicketsCommand } from "./list-tickets";

test("CLI filters the full ticket set before reading a bounded bodyless page", async () => {
  const storage = plannerStorage();
  for (let i = 0; i < 103; i++)
    await putTicket(storage, {
      id: `t-${i}`,
      shorthand: `T-${i}`,
      title: String(i),
      content: "large".repeat(1000),
      archived: false,
      statusId: i >= 100 ? "done" : "ready",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  const ctx = makeCommandContext({ storage, params: {} });
  const records = storage.records;
  const get = records.get.bind(records),
    getMany = records.getMany.bind(records),
    query = records.query.bind(records);
  records.get = async (id) => {
    if (id.startsWith("t-")) throw new Error("List read a ticket body");
    return get(id);
  };
  records.getMany = async (ids) => {
    if (ids.some((id) => id.startsWith("t-"))) throw new Error("List read ticket bodies");
    return getMany(ids);
  };
  records.query = async (input) => {
    if (["ticket", "tickets"].includes(input.kind)) throw new Error("List queried full ticket bodies");
    return query(input);
  };
  const result = await listTicketsCommand.run(ctx, { status: "done", limit: 2 } as never);
  expect(result).toMatchObject({ total: 3 });
  expect(result.tickets).toHaveLength(2);
  expect(result.cursor).toBeString();
});

test("CLI listing restarts a changed first page but refuses a stale continuation", async () => {
  const storage = plannerStorage();
  const save = (id: string) =>
    putTicket(storage, {
      id,
      shorthand: `T-${id}`,
      title: id,
      content: id,
      archived: false,
      statusId: "ready",
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
    });
  await save("first");
  const models = storage.records.readModels;
  const query = models.project.bind(models);
  let changed = false;
  models.project = async (input) => {
    if (input.fields?.includes("title") && !changed) {
      changed = true;
      await save("arrived");
    }
    return query(input);
  };
  const ctx = makeCommandContext({ storage, params: {} });
  const first = await listTicketsCommand.run(ctx, { limit: 1 } as never);
  expect(first.total).toBe(2);
  expect(first.tickets).toHaveLength(1);
  expect(first.cursor).toBeString();
  await save("later");
  await expect(listTicketsCommand.run(ctx, { limit: 1, cursor: first.cursor } as never)).rejects.toThrow("stale");
});

test("CLI matches a shared option ID under either current property without counting a ticket twice", async () => {
  const storage = plannerStorage();
  for (const id of ["team", "track", "removed"]) {
    await putTag(storage, {
      id,
      name: id,
      sortOrder: 1,
      type: "multi_select",
      options: (id === "removed" ? ["other"] : ["blue"]).map((id) => ({
        id,
        name: id,
        color: "blue",
        sortOrder: 0,
        icon: null,
        description: null,
      })),
    });
  }
  for (const [id, keys] of [
    ["first", ["team"]],
    ["second", ["track"]],
    ["both", ["team", "track"]],
    ["old", ["removed"]],
  ] as const) {
    await putTicket(storage, {
      id,
      shorthand: `T-${id}`,
      title: id,
      content: `# ${id}`,
      statusId: "ready",
      tags: Object.fromEntries(keys.map((key) => [key, ["blue"]])),
      createdAt: "2026-01-01",
      updatedAt: "2026-01-01",
      archived: false,
    });
  }
  const ctx = makeCommandContext({ storage, params: {} });
  const result = await listTicketsCommand.run(ctx, { tags: ["blue"] } as never);
  expect(result.total).toBe(3);
  expect(result.tickets.map((ticket) => ticket.title).sort()).toEqual(["both", "first", "second"]);
});
