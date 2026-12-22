import { expect, test } from "bun:test";
import { plannerStorage } from "./planner-storage.fixture";

import { putTicket, ticketContext } from "./ticket-context.fixture";
import { readTicketDependencyClosure } from "./ticket-dependency-reads";

test("dependency traversal reads bounded metadata frontiers without dependency bodies", async () => {
  const storage = plannerStorage();
  const ids = Array.from({ length: 203 }, (_, i) => String(i));
  const base = {
    content: "Body ".repeat(1000),
    statusId: "ready",
    archived: false,
    sortOrder: 0,
    createdAt: "before",
    updatedAt: "after",
  };
  for (const id of [...ids, "unrelated", "root"])
    await putTicket(storage, { ...base, id, shorthand: `T-${id}`, title: id, dependsOn: id === "root" ? ids : [] });
  const ctx = ticketContext(storage);
  const records = storage.records;
  const get = records.get.bind(records),
    getMany = records.getMany.bind(records),
    query = records.query.bind(records);
  const dependency = new Set([...ids, "unrelated"]);
  records.get = async (id) => {
    if (dependency.has(id)) throw Error("Dependency body read");
    return get(id);
  };
  records.getMany = async (ids) => {
    if (ids.some((id) => dependency.has(id))) throw Error("Dependency bodies read");
    return getMany(ids);
  };
  records.query = async (input) => {
    if (["ticket", "tickets"].includes(input.kind)) throw Error("Ticket body query");
    return query(input);
  };
  const identity = ctx.resources.identityMany;
  const sizes: number[] = [];
  ctx.resources.identityMany = async (input) => {
    sizes.push(input.ids.length);
    return identity(input);
  };
  const closure = await readTicketDependencyClosure(ctx, "root");
  expect(closure.tickets).toHaveLength(204);
  expect(Math.max(...sizes)).toBe(100);
  expect(closure.tickets.some(({ id }) => id === "unrelated")).toBe(false);
});
