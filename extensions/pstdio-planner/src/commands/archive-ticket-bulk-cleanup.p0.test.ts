import { expect, test } from "bun:test";
import { plannerStorage } from "../data/planner-storage.fixture";

import { ticketsCollection } from "../data/ticket-context.fixture";
import { prepareArchiveContext } from "./archive-context.fixture";
import { archiveTicketColumnAction } from "./archive-ticket";
import { makeCommandArgs, makeCommandContext } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";

const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

const seedColumn = async (count: number) => {
  const storage = plannerStorage();
  const tickets = [];
  for (let index = 0; index < count; index++) {
    tickets.push(
      await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: `Ticket ${index + 1}` } })),
    );
  }
  const workspaces = tickets.map((ticket) => ({
    id: `workspace-${ticket.id}`,
    anchors_json: [{ type: "ticket", id: ticket.id, shorthand: ticket.shorthand }],
  }));
  return { storage, tickets, workspaces, columnId: tickets[0].statusId! };
};

test("bounded archive writes progress while the preceding page discovers workspace cleanup", async () => {
  const { storage, tickets, columnId } = await seedColumn(101);
  const entered = deferred();
  const release = deferred();
  let queries = 0;
  const archived = deferred();
  const commit = storage.records.commit.bind(storage.records);
  const completed = new Set<string>();
  storage.records.commit = async (input) => {
    const result = await commit(input);
    if (result.state !== "refused")
      for (const edit of input.edits) {
        if ("set" in edit && edit.set?.["/archived"] === true) completed.add(edit.id);
      }
    if (completed.size === tickets.length) archived.resolve();
    return result;
  };
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      workspaces: {
        query: async () => {
          if (++queries === 1) {
            entered.resolve();
            await release.promise;
          }
          return { items: [], nextCursor: null };
        },
      },
    },
  });
  const command = archiveTicketColumnAction(ctx, { columnId, actionId: "archive_all" });
  try {
    await entered.promise;
    await archived.promise;
    expect((await ticketsCollection(storage).get(tickets[100].id))?.archived).toBe(true);
  } finally {
    release.resolve();
    await command;
  }
}, 10_000);

test("bulk archives 28 tickets before host workspace cleanup completes", async () => {
  const { storage, tickets, workspaces, columnId } = await seedColumn(28);
  const cleanupStarted = deferred();
  const releaseCleanup = deferred();
  const cleanupFinished = deferred();
  const deleted: string[] = [];
  let changed = false;
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      events: {
        emit: async () => {
          changed = true;
          return { delivered: 0 };
        },
      },
      workspaces: {
        list: async () => workspaces,
        delete: async (id) => {
          cleanupStarted.resolve();
          await releaseCleanup.promise;
          deleted.push(id);
          if (deleted.length === workspaces.length) cleanupFinished.resolve();
        },
      },
    },
  });

  await prepareArchiveContext(ctx);
  const command = archiveTicketColumnAction(ctx, { columnId, actionId: "archive_all" });
  try {
    const result = await command;
    await cleanupStarted.promise;

    expect(result.archivedCount).toBe(tickets.length);
    expect((await ticketsCollection(storage).list()).every((ticket) => ticket.archived)).toBe(true);
    expect(changed).toBe(true);
    expect(deleted).toEqual([]);
  } finally {
    releaseCleanup.resolve();
    await cleanupFinished.promise;
  }

  expect(deleted.sort()).toEqual(workspaces.map((workspace) => workspace.id).sort());
});

test("bulk cleanup attempts every workspace and reports all deletion failures", async () => {
  const { storage, tickets, workspaces, columnId } = await seedColumn(4);
  const targets: string[] = [];
  const commentPosted = deferred();
  const attempted: string[] = [];
  const deleted: string[] = [];
  const comments: unknown[] = [];
  const failedIds = new Set([workspaces[0].id, workspaces[2].id]);
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      workspaces: {
        list: async () => workspaces,
        delete: async (id) => {
          attempted.push(id);
          if (failedIds.has(id)) throw new Error(`Cannot delete ${id}`);
          deleted.push(id);
        },
      },
      activity: {
        publish: async (ref: { id: string }, comment: unknown) => {
          targets.push(ref.id);
          comments.push(comment);
          if (targets.length >= 2) commentPosted.resolve();
        },
      } as never,
    },
  });

  await prepareArchiveContext(ctx);
  await archiveTicketColumnAction(ctx, { columnId, actionId: "archive_all" });
  await commentPosted.promise;

  expect(attempted.sort()).toEqual(workspaces.map((workspace) => workspace.id).sort());
  expect(deleted.sort()).toEqual([workspaces[1].id, workspaces[3].id].sort());
  expect((await ticketsCollection(storage).list()).every((ticket) => ticket.archived)).toBe(true);
  expect(targets.sort()).toEqual([tickets[0].id, tickets[2].id].sort());
  expect(comments).toContainEqual(
    expect.objectContaining({ kind: "comment", body: expect.stringContaining("Workspace cleanup failed") }),
  );
});

test("a failed cleanup enqueue still refreshes the board and records the error on the archived ticket", async () => {
  const { storage, tickets, columnId, workspaces } = await seedColumn(2);
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: { workspaces: { list: async () => workspaces.slice(0, 1) } },
  });
  await prepareArchiveContext(ctx);
  ctx.automation.enqueue = async () => {
    throw new Error("Not available");
  };
  const targets: string[] = [];
  ctx.activity.publish = (async (ref: { id: string }) => {
    targets.push(ref.id);
  }) as never;
  let refreshed = false;
  ctx.events.emit = (async () => {
    refreshed = true;
  }) as never;
  expect(await archiveTicketColumnAction(ctx, { columnId, actionId: "archive_all" })).toEqual({ archivedCount: 2 });
  expect(targets).toEqual([tickets[0].id]);
  expect(refreshed).toBe(true);
});
