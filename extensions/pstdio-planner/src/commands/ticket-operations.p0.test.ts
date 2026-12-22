import { expect, test } from "bun:test";
import { moveTicket } from "../data/move-ticket";
import { ticketCollection, ticketFieldsCommand } from "./ticket-collection";
import { ticketMoveFixture } from "./ticket-move.fixture";

test("ticket discovery and moves work without any view", async () => {
  const f = await ticketMoveFixture();
  const { fields } = await ticketFieldsCommand.run(f.ctx, {});
  expect(ticketCollection.ref).toEqual({ kind: "collection", id: "tickets" });
  expect(fields.find((field) => field.id === "status")?.options?.some((item) => item.value === "done")).toBe(true);
  expect(fields.find((field) => field.id === "archived")?.displayable).toBe(true);
  expect(fields.every((item) => !("display" in item || "icon" in item))).toBe(true);
  const [first, second, third] = f.tickets;
  await moveTicket(f.ctx, { ticketId: third.id, changes: { status: "done" }, order: { beforeTicketId: first.id } });
  expect(await f.ordered()).toEqual([third.id, first.id, second.id]);
  expect(f.events).toEqual(["tickets.changed"]);
  await moveTicket(f.ctx, { ticketId: third.id, changes: { status: "ready" } });
  expect(await f.ordered()).toEqual([third.id, first.id, second.id]);
  await moveTicket(f.ctx, { ticketId: third.id, changes: {}, order: {} });
  expect(await f.ordered()).toEqual([first.id, second.id, third.id]);
});
test("invalid destinations cannot partially change a ticket", async () => {
  const f = await ticketMoveFixture();
  const [first] = f.tickets;
  for (const changes of [
    { status: "missing" },
    { status: "done", priority: "unknown" },
    { milestone: "missing" },
    { other: "unknown" },
    { status: [] },
  ]) {
    await expect(moveTicket(f.ctx, { ticketId: first.id, changes })).rejects.toThrow();
  }
  await expect(
    moveTicket(f.ctx, { ticketId: first.id, changes: { status: "done" }, order: { beforeTicketId: "gone" } }),
  ).rejects.toThrow();
  expect(f.writes).toEqual([]);
  expect(f.events).toEqual([]);
});

test("the command-only Planner exports the same operations without creating any UI", async () => {
  const { plannerData } = await import("../planner-data");
  expect("views" in plannerData).toBe(false);
  expect(plannerData.collections[0].ref).toEqual(ticketCollection.ref);
  for (const id of ["tickets.page", "tickets.move", "tickets.fields", "tickets.views", "review"])
    expect(plannerData.commands.some((item) => item.id === id)).toBe(true);
});

test("unknown tickets fail before changing status, order or milestones", async () => {
  const f = await ticketMoveFixture();
  for (const order of [undefined, {}]) {
    await expect(moveTicket(f.ctx, { ticketId: "gone", changes: { status: "done" }, order })).rejects.toThrow(
      "Unknown ticket",
    );
  }
  expect(f.writes).toEqual([]);
  expect(f.events).toEqual([]);
});

test("ticket operations have no presentation or webview dependencies", async () => {
  for (const name of [
    "query-ticket-page",
    "ticket-view-fields",
    "ticket-view-selection",
    "ticket-details",
    "ticket-relationships",
    "move-ticket",
  ]) {
    const source = await Bun.file(new URL(`../data/${name}.ts`, import.meta.url)).text();
    expect(source).not.toMatch(
      /["'](?:@pstdio\/ui|@chakra-ui\/|react(?:-dom)?(?:\/|["'])|@pstdio\/sdk\/extensions\/react|\.\.\/views\/|\.\/ticket-(?:board|presentation)|\.\/mappers)|\b(?:Kanban|DataTable|ResourceList)Renderer\w*/,
    );
  }
});
