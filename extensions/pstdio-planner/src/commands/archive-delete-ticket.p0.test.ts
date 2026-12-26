import { describe, expect, test } from "bun:test";
import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";

import { createTicketFile, updateTicketFile } from "../data/file-operations";
import { plannerStorage } from "../data/planner-storage.fixture";
import { ticketFileGroup } from "../data/ticket-file-content";
import { ticketAddresses } from "../data/ticket-record-address";

const legacy = async (storage: ReturnType<typeof plannerStorage>, ticketId: string, content = "# Legacy") => {
  const id = projectCollectionItemId(storage.records.projectId, "tickets", ticketId);
  await storage.records.commit({
    operationId: storage.records.ids.create(),
    edits: [{ kind: "tickets", id, replace: { value: { id: ticketId, content } } }],
  });
  return id;
};
const seedRequest = async (storage: ReturnType<typeof plannerStorage>, ticketId: string) => {
  const kind = "planner-review-requests";
  const id = projectCollectionItemId(storage.records.projectId, kind, "request");
  await storage.records.commit({
    operationId: storage.records.ids.create(),
    edits: [{ kind, id, replace: { value: { id: "request", ticketId } } }],
  });
  return id;
};
const ticketFiles = (storage: ReturnType<typeof plannerStorage>, ticketId: string) => {
  const group = ticketFileGroup(ticketId);
  return {
    list: () => storage.files.list(group),
    put: (input: Parameters<typeof storage.files.put>[0]) => storage.files.put(input, group),
  };
};

import { seedTicketIdentity, ticketContext, ticketsCollection } from "../data/ticket-context.fixture";
import { plannerTicketsChanged } from "../events";
import { reviewRequestCleanupHook } from "../hooks/review-request-cleanup";
import { queuedRun, seedWorkspaceLinks } from "./archive-context.fixture";
import { archiveTicketCommand } from "./archive-ticket";
import { makeCommandArgs } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import {
  cleanupDeletedTicketCommand,
  deleteTicketCommand,
  recoverTicketCleanupHook,
  resumeTicketCleanupCommand,
} from "./delete-ticket";

type CleanupJob = Parameters<typeof cleanupDeletedTicketCommand.run>[1];

describe("archiveTicketCommand", () => {
  test("archives a ticket so it drops off the board", async () => {
    const storage = plannerStorage();
    const created = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "X" } }));

    await archiveTicketCommand.run(
      ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: created.id } } }),
    );

    expect((await ticketsCollection(storage).get(created.id))?.archived).toBe(true);
    const { runTicketsQuery } = await import("../data/query.fixture");
    const result = await runTicketsQuery({
      ...ticketContext(storage),
      projectId: "proj-1",
      filter: { conjunction: "and", rules: [{ attributeId: "archived", condition: "is-any-of", value: ["active"] }] },
    });
    expect(result.rows).toHaveLength(0);
  });
});

describe("deleteTicketCommand", () => {
  test("removes a ticket from storage", async () => {
    const storage = plannerStorage();
    const created = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "X" } }));

    await deleteTicketCommand.run(
      ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: created.id } } }),
    );

    expect(await ticketsCollection(storage).get(created.id)).toBeUndefined();
  });

  test("dashboard deletion uses one canonical read and confirms while cleanup hooks are pending", async () => {
    const storage = plannerStorage();
    const ticket = await createTicketCommand.run(
      ...makeCommandArgs({ storage, params: { title: "Deferred cleanup" } }),
    );
    const file = await createTicketFile({ ...ticketContext(storage), ticketId: ticket.id, name: "plan.md" });
    await updateTicketFile({ ...ticketContext(storage), ticketId: ticket.id, fileId: file.id, content: "# Plan" });
    const blobs = ticketFiles(storage, ticket.id);
    const jobs: string[] = [];
    const signals: string[] = [];
    const reads: string[][] = [];
    const read = storage.records.getMany.bind(storage.records);
    storage.records.getMany = async (id) => {
      reads.push(id);
      return read(id);
    };
    const releaseHooks = Promise.withResolvers<void>();
    const hooksStarted = Promise.withResolvers<void>();
    let cleanup: Promise<unknown> | undefined;
    const ctx = makeCommandArgs({
      storage,
      params: {},
      overrides: { source: "dashboard", resource: { type: "ticket", id: ticket.id } },
    })[0];
    ctx.resources.findByShorthand = async () => {
      throw new Error("Deletion by ID must not resolve shorthand.");
    };
    ctx.resources.identity = async () => {
      throw new Error("Deletion by ID must not read ticket identity.");
    };
    ctx.automation.enqueue = async (input) => {
      expect(input.command).toEqual(cleanupDeletedTicketCommand.ref);
      expect(reads).toEqual([ticketAddresses(storage, ticket.id)]);
      jobs.push(String(input.input.params?.ticketId));
      cleanup = Promise.resolve(cleanupDeletedTicketCommand.run(ctx, input.input.params as CleanupJob));
      return queuedRun();
    };
    ctx.events.emit = async (event, payload) => {
      expect<unknown>(event).toEqual(plannerTicketsChanged);
      expect<unknown>(payload).toEqual({ ticketId: ticket.id, deleted: true });
      signals.push("board changed");
      hooksStarted.resolve();
      await releaseHooks.promise;
      return { delivered: 0 };
    };
    ctx.resources.removed = async ({ id }) => {
      signals.push(id);
    };
    try {
      await expect(deleteTicketCommand.run(ctx, {})).resolves.toEqual({ id: ticket.id });
      await hooksStarted.promise;
      expect(await ticketsCollection(storage).get(ticket.id)).toBeUndefined();
      expect(jobs).toEqual([ticket.id]);
      expect(signals).toEqual(["board changed"]);
      expect(await blobs.list()).toHaveLength(1);
    } finally {
      releaseHooks.resolve();
      await cleanup;
    }
    expect(signals).toEqual(["board changed", ticket.id]);
    expect(await blobs.list()).toEqual([]);
    await expect(deleteTicketCommand.run(ctx, {})).resolves.toEqual({ id: ticket.id });
    expect(jobs).toEqual([ticket.id]);
  });

  test.each([
    ["a legacy ticket", false, false],
    ["a legacy ticket with a concurrent edit", true, false],
    ["colliding ticket records with a concurrent edit", true, true],
  ])("dashboard deletion cleans up %s", async (_case, edit, collision) => {
    const storage = plannerStorage();
    await storage.records.migrate(4, async () => {});
    const ticketId = "legacy";
    const legacyId = await legacy(storage, ticketId);
    const nativeId = projectRecordId(storage.records.projectId, `ticket:${ticketId}`);
    if (collision) {
      await storage.records.commit({
        operationId: storage.records.ids.create(),
        edits: [{ kind: "ticket", id: nativeId, replace: { id: ticketId, content: "# Native shadow" } }],
      });
    }
    const request = await seedRequest(storage, ticketId);
    const blobs = ticketFiles(storage, ticketId);
    await blobs.put({ name: "notes.md", data: new TextEncoder().encode("Legacy ticket notes") });
    const override = storage;
    const [ctx] = makeCommandArgs({
      storage: override,
      params: {},
      overrides: { source: "dashboard", resource: { type: "ticket", id: ticketId } },
    });
    let cleanup: Promise<unknown> | undefined;
    let jobs = 0;
    ctx.automation.enqueue = async ({ input }) => {
      jobs += 1;
      if (edit) await legacy(storage, ticketId, "# Concurrent edit");
      cleanup = Promise.resolve(
        cleanupDeletedTicketCommand.run(ctx, input.params as Parameters<typeof cleanupDeletedTicketCommand.run>[1]),
      );
      return queuedRun();
    };
    ctx.events.emit = async (_event, payload) => {
      const change = payload as Parameters<typeof reviewRequestCleanupHook.run>[1];
      await reviewRequestCleanupHook.run(ctx as never, change);
      return { delivered: 1 };
    };

    await expect(deleteTicketCommand.run(ctx, {})).resolves.toEqual({ id: ticketId });
    await cleanup;

    expect(jobs).toBe(1);
    expect(await storage.records.get(legacyId)).toBeUndefined();
    if (collision) expect(await storage.records.deletion(nativeId)).toBe("deleted");
    expect(await storage.records.get(request)).toBeUndefined();
    expect(await blobs.list()).toEqual([]);
  });

  test("direct deletion retires a colliding native record before removing the ticket's blobs", async () => {
    const storage = plannerStorage();
    await storage.records.migrate(4, async () => {});
    const ticketId = "legacy";
    const legacyId = await legacy(storage, ticketId);
    const nativeId = projectRecordId(storage.records.projectId, `ticket:${ticketId}`);
    await storage.records.commit({
      operationId: storage.records.ids.create(),
      edits: [{ kind: "ticket", id: nativeId, replace: { id: ticketId, content: "# Native shadow" } }],
    });
    const blobs = ticketFiles(storage, ticketId);
    await blobs.put({ name: "notes.md", data: new TextEncoder().encode("Ticket notes") });
    const override = storage;
    await deleteTicketCommand.run(
      ...makeCommandArgs({ storage: override, params: {}, overrides: { resource: { type: "ticket", id: ticketId } } }),
    );

    expect(await storage.records.get(legacyId)).toBeUndefined();
    expect(await storage.records.deletion(nativeId)).toBe("deleted");
    expect(await blobs.list()).toEqual([]);
  });

  test("dashboard deletion leaves the ticket live if cleanup cannot be queued", async () => {
    const storage = plannerStorage();
    const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Keep on failure" } }));
    const ctx = makeCommandArgs({
      storage,
      params: {},
      overrides: { source: "dashboard", resource: ticket.resource },
    })[0];
    ctx.automation.enqueue = async () => {
      throw new Error("Cleanup queue unavailable");
    };
    await expect(deleteTicketCommand.run(ctx, {})).rejects.toThrow("Cleanup queue unavailable");
    expect((await ticketsCollection(storage).get(ticket.id))?.id).toBe(ticket.id);
  });

  test("deletes the ticket's file bodies with the ticket", async () => {
    const storage = plannerStorage();
    const created = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "X" } }));
    const file = await createTicketFile({ ...ticketContext(storage), ticketId: created.id, name: "plan.md" });
    await updateTicketFile({ ...ticketContext(storage), ticketId: created.id, fileId: file.id, content: "# Plan" });
    const blobs = ticketFiles(storage, created.id);
    expect(await blobs.list()).toHaveLength(1);

    await deleteTicketCommand.run(
      ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: created.id } } }),
    );

    expect(await blobs.list()).toEqual([]);
  });
});

describe("direct legacy ticket deletion", () => {
  test.each(["legacy", "T-1"])("retries stored file cleanup for %s", async (ref) => {
    const storage = plannerStorage();
    await storage.records.migrate(4, async () => {});
    const ticketId = "legacy";
    const legacyId = await legacy(storage, ticketId);
    const request = await seedRequest(storage, ticketId);
    const blobs = ticketFiles(storage, ticketId);
    await blobs.put({ name: "notes.md", data: new TextEncoder().encode("Ticket notes") });
    let fail = true;
    const override = {
      ...storage,
      files: {
        ...storage.files,
        delete: async (id: string) => {
          if (fail) throw new Error("Temporary file deletion failure");
          return storage.files.delete(id);
        },
      },
    };
    seedTicketIdentity(override, { id: ticketId, shorthand: "T-1" });
    const [ctx] = makeCommandArgs({ storage: override, params: {}, overrides: { source: "cli" } });
    const params = { id: ref } as never;
    ctx.events.emit = async (_event, payload) => {
      const change = payload as Parameters<typeof reviewRequestCleanupHook.run>[1];
      await reviewRequestCleanupHook.run(ctx as never, change);
      return { delivered: 1 };
    };

    await expect(deleteTicketCommand.run(ctx, params)).rejects.toThrow("Temporary file deletion failure");
    expect(await storage.records.get(legacyId)).toBeUndefined();
    fail = false;
    ctx.resources.findByShorthand = async () => [];
    await expect(deleteTicketCommand.run(ctx, params)).resolves.toEqual({ id: ticketId });

    expect(await storage.records.get(request)).toBeUndefined();
    expect(await blobs.list()).toEqual([]);
  });
});

test.each([
  "dashboard",
  "cli",
] as const)("%s offline deletion recovers only on the originating device after restart", async (source) => {
  const storage = plannerStorage();
  const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Offline" } }));
  const blobs = ticketFiles(storage, ticket.id);
  await blobs.put({ name: "notes.md", data: new Uint8Array([5]) });
  const [first] = makeCommandArgs({
    storage,
    params: {},
    overrides: { source, resource: { type: "ticket", id: ticket.id } },
  });
  const deletion = storage.records.deletion.bind(storage.records);
  let pending = true;
  storage.records.deletion = async (id) => (pending && id === ticket.id ? "pending" : deletion(id));
  // Discard every in-memory job, as a stopped host does.
  first.automation.enqueue = async () => queuedRun();
  await deleteTicketCommand.run(first, {});
  const [ctx] = makeCommandArgs({ storage, params: {} });
  await seedWorkspaceLinks(ctx, [{ id: "unused", anchors_json: [{ type: "ticket", id: ticket.id }] }]);
  const actions: string[] = [];
  ctx.events.emit = async () => {
    actions.push("event");
    return { delivered: 1 };
  };
  ctx.resources.removed = async () => {
    actions.push("removed");
  };
  ctx.workspaces.delete = async (id) => {
    actions.push(id);
  };
  const jobs: Parameters<typeof resumeTicketCleanupCommand.run>[1][] = [];
  ctx.automation.enqueue = async (input) => {
    expect(input.command).toEqual(resumeTicketCleanupCommand.ref);
    if (jobs.length) expect(Date.parse(input.notBefore!)).toBeGreaterThan(Date.now());
    jobs.push(input.input.params!);
    return queuedRun();
  };
  const opened = () =>
    recoverTicketCleanupHook.run(
      { ...ctx, eventId: recoverTicketCleanupHook.event.id, deliveryId: "reopen" },
      { projectId: ctx.projectId },
    );
  const local = ctx.workspaces.getDevice;
  ctx.workspaces.getDevice = async () => ({ deviceId: "other", deviceName: "Other" });
  await opened();
  expect(jobs).toHaveLength(0);
  ctx.workspaces.getDevice = local;
  await opened();
  expect(jobs).toHaveLength(1);
  await resumeTicketCleanupCommand.run(ctx, jobs[0]!);
  expect(jobs).toHaveLength(2);
  expect(actions).toEqual([]);
  expect(await blobs.list()).toHaveLength(1);

  pending = false;
  ctx.workspaces.getDevice = async () => ({ deviceId: "other", deviceName: "Other" });
  await resumeTicketCleanupCommand.run(ctx, jobs[1]!);
  ctx.workspaces.getDevice = local;
  await cleanupDeletedTicketCommand.run(ctx, { ticketId: ticket.id, intentId: "stale" });
  expect(actions).toEqual([]);
  await resumeTicketCleanupCommand.run(ctx, jobs[1]!);
  await resumeTicketCleanupCommand.run(ctx, jobs[1]!);
  await opened();
  expect(jobs).toHaveLength(2);
  expect(actions).toEqual(["event", "unused", "removed"]);
  expect(await blobs.list()).toHaveLength(0);
});

test("a cleanup queued before a refused delete leaves a live ticket untouched", async () => {
  const storage = plannerStorage();
  const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Keep" } }));
  const blobs = ticketFiles(storage, ticket.id);
  await blobs.put({ name: "notes.md", data: new Uint8Array([5]) });
  const [ctx] = makeCommandArgs({
    storage,
    params: {},
    overrides: { source: "dashboard", resource: { type: "ticket", id: ticket.id } },
  });
  const actions: string[] = [];
  let job: CleanupJob | undefined;
  ctx.automation.enqueue = async ({ input }) => {
    job = input.params as CleanupJob;
    actions.push("queued");
    return queuedRun();
  };
  ctx.resources.removed = async () => {
    actions.push("removed");
  };
  ctx.events.emit = async () => {
    actions.push("emitted");
    return { delivered: 1 };
  };
  const commit = storage.records.commit.bind(storage.records);
  storage.records.commit = async (input) =>
    input.edits.some((edit) => "delete" in edit)
      ? { operationId: input.operationId, state: "refused", conflicts: [] }
      : commit(input);
  await expect(deleteTicketCommand.run(ctx, {})).rejects.toThrow("kept changing");
  await cleanupDeletedTicketCommand.run(ctx, job!);
  expect(actions).toEqual(["queued"]);
  expect(await blobs.list()).toHaveLength(1);
  expect((await ticketsCollection(storage).get(ticket.id))?.title).toBe("Keep");
});

test("recovered deletions report a workspace cleanup failure without repeating the deletion", async () => {
  const storage = plannerStorage();
  const ticket = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "Removed" } }));
  const [ctx] = makeCommandArgs({
    storage,
    params: {},
    overrides: { source: "dashboard", resource: { type: "ticket", id: ticket.id } },
  });
  ctx.automation.enqueue = async () => queuedRun();
  await deleteTicketCommand.run(ctx, {});
  await seedWorkspaceLinks(ctx, [{ id: "unused", anchors_json: [{ type: "ticket", id: ticket.id }] }]);
  let attempts = 0;
  ctx.workspaces.delete = async () => {
    attempts++;
    throw new Error("Provider unavailable");
  };
  await expect(resumeTicketCleanupCommand.run(ctx, {})).rejects.toThrow("Workspace cleanup failed");
  await resumeTicketCleanupCommand.run(ctx, {});
  expect(attempts).toBe(1);
});
