import { describe, expect, test } from "bun:test";
import { plannerStorage } from "../data/planner-storage.fixture";

import { seedDefaultStatuses, seedDefaultTags } from "../data/seed";
import { ticketsCollection } from "../data/ticket-context.fixture";
import { makeCommandArgs } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { listTicketsCommand } from "./list-tickets";

describe("listTicketsCommand", () => {
  test("rebuilds a summary when sync changes a ticket during display-name enrichment", async () => {
    const storage = plannerStorage();
    const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Local" } }));
    const query = storage.records.query.bind(storage.records);
    let changed = false;
    let projected = false;
    const models = storage.records.readModels;
    const project = models.project.bind(models);
    models.project = async (input) => {
      const page = await project(input);
      if (page.rows.some((row) => row.fields.title === "Local")) projected = true;
      return page;
    };
    storage.records.query = async (input) => {
      const page = await query(input);

      if (input.kind === "ticket-statuses" && projected && !changed) {
        changed = true;
        await ticketsCollection(storage).put(ticket.id, { ...ticket, title: "Synced", content: "# Synced" });
      }
      return page;
    };

    const result = await listTicketsCommand.run(...makeCommandArgs({ storage, params: {} }));

    expect(result.tickets.map(({ title }) => title)).toEqual(["Synced"]);
  });

  test("propagates unrelated storage failures without restarting the read", async () => {
    const storage = plannerStorage();
    await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Local" } }));
    const models = storage.records.readModels;
    const query = models.project.bind(models);
    let pageQueries = 0;
    models.project = async (input) => {
      if (input.fields?.includes("title")) {
        pageQueries++;
        throw new Error("Storage unavailable");
      }
      return query(input);
    };

    await expect(listTicketsCommand.run(...makeCommandArgs({ storage, params: {} }))).rejects.toThrow(
      "Storage unavailable",
    );
    expect(pageQueries).toBe(1);
  });

  test("restarts a first-page summary across successive sync revisions", async () => {
    const storage = plannerStorage();
    const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Local" } }));
    const models = storage.records.readModels;
    const query = models.project.bind(models);
    let revisionChecks = 0;
    models.project = async (input) => {
      if (input.fields?.includes("title")) {
        revisionChecks++;
        if (revisionChecks <= 2)
          await ticketsCollection(storage).put(ticket.id, {
            ...ticket,
            title: `Synced ${revisionChecks}`,
            content: `# Synced ${revisionChecks}`,
          });
      }
      return query(input);
    };

    const result = await listTicketsCommand.run(...makeCommandArgs({ storage, params: {} }));

    expect(revisionChecks).toBe(3);
    expect(result.total).toBe(1);
    expect(result.tickets.map(({ title }) => title)).toEqual(["Synced 2"]);
  });

  test("returns display rows and filters by status and parent", async () => {
    const storage = plannerStorage();
    await seedDefaultStatuses(storage);
    await seedDefaultTags(storage);
    const parent = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Parent" } }));
    const child = await createTicketCommand.run(
      ...makeCommandArgs({
        storage,
        params: { title: "Child", status: "In Progress", tags: ["High"], parent: parent.shorthand },
      }),
    );

    const all = await listTicketsCommand.run(...makeCommandArgs({ storage, params: {} }));
    expect(all.tickets).toHaveLength(2);

    const childRow = all.tickets.find((row) => row.shorthand === child.shorthand)!;
    expect(childRow.status).toBe("In Progress");
    expect(childRow.tags).toEqual(["High"]);

    const children = await listTicketsCommand.run(
      ...makeCommandArgs({ storage, params: { parent: parent.shorthand } }),
    );
    expect(children.tickets.map((row) => row.shorthand)).toEqual([child.shorthand]);

    const inProgress = await listTicketsCommand.run(...makeCommandArgs({ storage, params: { status: "In Progress" } }));
    expect(inProgress.tickets.map((row) => row.shorthand)).toEqual([child.shorthand]);
  });

  test("hides archived and draft tickets by default; flags select that subset", async () => {
    const storage = plannerStorage();
    await seedDefaultStatuses(storage);
    const open = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Open" } }));
    const done = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Done" } }));
    const draft = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Draft" } }));
    await ticketsCollection(storage).put(done.id, { ...done, archived: true });
    await ticketsCollection(storage).put(draft.id, { ...draft, draft: true });

    const byDefault = await listTicketsCommand.run(...makeCommandArgs({ storage, params: {} }));
    expect(byDefault.tickets.map((row) => row.shorthand)).toEqual([open.shorthand]);

    const archived = await listTicketsCommand.run(...makeCommandArgs({ storage, params: { archived: true } }));
    expect(archived.tickets.map((row) => row.shorthand)).toEqual([done.shorthand]);

    const drafts = await listTicketsCommand.run(...makeCommandArgs({ storage, params: { draft: true } }));
    expect(drafts.tickets.map((row) => row.shorthand)).toEqual([draft.shorthand]);
  });
});

test("lists only children with every selected tag, and continues an unchanged page", async () => {
  const storage = plannerStorage();
  const create = (title: string, tags: string[], parent?: string) =>
    createTicketCommand.run(...makeCommandArgs({ storage, params: { title, tags, parent } }));
  const parent = await create("Parent", []);
  await create("Both", ["High", "Bug"], parent.shorthand);
  await create("Only high", ["High"], parent.shorthand);
  await create("Other", ["High", "Bug"]);
  await create("Both again", ["High", "Bug"], parent.shorthand);
  const list = (cursor?: string) =>
    listTicketsCommand.run(
      ...makeCommandArgs({ storage, params: { tags: ["High", "Bug"], parent: parent.shorthand, limit: 1, cursor } }),
    );
  const first = await list();
  expect(first.total).toBe(2);
  expect(first.cursor).toBeString();
  const second = await list(first.cursor!);
  expect([...first.tickets, ...second.tickets].map((t) => t.title).sort()).toEqual(["Both", "Both again"]);
  expect(second.cursor).toBeNull();
});
