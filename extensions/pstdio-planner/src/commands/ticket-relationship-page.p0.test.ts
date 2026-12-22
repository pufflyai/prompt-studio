import { expect, test } from "bun:test";
import { queryTicketNavigationPage } from "../data/navigation-queries";
import { plannerStorage } from "../data/planner-storage.fixture";
import { putTicket, ticketContext } from "../data/ticket-context.fixture";
import type { Ticket } from "../data/types";

test("a ticket with hundreds of prerequisites reads bodyless relationship pages", async () => {
  const storage = plannerStorage();
  const context = ticketContext(storage);
  const make = (id: string): Ticket => ({
    id,
    shorthand: `T-${id}`,
    title: id,
    content: "large body".repeat(1000),
    archived: false,
    statusId: "ready",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  });
  const ids = Array.from({ length: 203 }, (_, i) => String(i));
  for (const id of ids) await putTicket(storage, make(id));
  const root = { ...make("root"), dependsOn: ids };
  await putTicket(storage, root);
  const noBodies = async (): Promise<never> => {
    throw new Error("Navigation read a ticket body");
  };
  storage.records.get = noBodies;
  storage.records.getMany = noBodies;
  const first = await queryTicketNavigationPage(context, root, "depends-on");
  expect(first.tickets).toHaveLength(100);
  expect(first.nextCursor).toBeString();
  const second = await queryTicketNavigationPage(context, root, "depends-on", first.nextCursor);
  expect(second.tickets).toHaveLength(100);
  const third = await queryTicketNavigationPage(context, root, "depends-on", second.nextCursor);
  expect(third.tickets).toHaveLength(3);
  expect(new Set([...first.tickets, ...second.tickets, ...third.tickets].map(({ id }) => id)).size).toBe(203);
});

test("navigation resolves aliases, excludes archived children and finds incoming references by ID or number", async () => {
  const storage = plannerStorage();
  const context = ticketContext(storage);
  const root = {
    id: "root",
    shorthand: "T-1",
    aliases: ["OLD-1"],
    title: "Parent",
    content: "Parent",
    archived: false,
    statusId: "ready",
    createdAt: "2026-01-01",
    updatedAt: "2026-01-01",
  };
  const child = {
    ...root,
    id: "child",
    shorthand: "T-2",
    aliases: [],
    parentId: root.id,
    dependsOn: ["OLD-1", "root"],
  };
  const archived = { ...child, id: "archived", shorthand: "T-3", archived: true };
  for (const ticket of [root, child, archived]) await putTicket(storage, ticket);
  for (const section of ["required-by", "sub-tickets"] as const) {
    const page = await queryTicketNavigationPage(context, root, section);
    expect(page.tickets.map(({ id }) => id)).toEqual(["child"]);
  }
  const page = await queryTicketNavigationPage(context, { ...child, dependsOn: ["old-1", "T-3"] }, "depends-on");
  expect(page.tickets.map(({ id }) => id).sort()).toEqual(["archived", "root"]);
  expect((await queryTicketNavigationPage(context, root, "depends-on")).tickets).toEqual([]);
});
