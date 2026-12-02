import { describe, expect, test } from "bun:test";
import { createMemoryStorage } from "@pstdio/sdk/testing";
import { createTicketFile, updateTicketFile } from "../data/file-operations";
import { runTicketsQuery } from "../data/query.fixture";
import { seedTicketIdentity, ticketContext, ticketsCollection } from "../data/ticket-context.fixture";
import { plannerTicketsChanged } from "../events";
import { reviewRequestCleanupHook } from "../hooks/review-request-cleanup";
import { gateCleanup } from "../timeline/commands/gate-cleanup";
import { queuedRun } from "./archive-context.fixture";
import { archiveTicketCommand } from "./archive-ticket";
import { makeCommandArgs } from "./command-context.fixture";
import { createTicketCommand } from "./create-ticket";
import { cleanupDeletedTicketCommand, deleteTicketCommand } from "./delete-ticket";

describe("archiveTicketCommand", () => {
  test("archives a ticket so it drops off the board", async () => {
    const storage = createMemoryStorage();
    const created = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "X" } }));

    await archiveTicketCommand.run(
      ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: created.id } } }),
    );

    expect((await ticketsCollection(storage).get(created.id))?.archived).toBe(true);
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
    const storage = createMemoryStorage();
    const created = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "X" } }));

    await deleteTicketCommand.run(
      ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: created.id } } }),
    );

    expect(await ticketsCollection(storage).get(created.id)).toBeUndefined();
  });

  test("dashboard deletion uses one canonical read and confirms while cleanup hooks are pending", async () => {
    const storage = createMemoryStorage();
    const ticket = await createTicketCommand.run(
      ...makeCommandArgs({ storage, params: { title: "Deferred cleanup" } }),
    );
    const file = await createTicketFile({ ...ticketContext(storage), ticketId: ticket.id, name: "plan.md" });
    await updateTicketFile({ ...ticketContext(storage), ticketId: ticket.id, fileId: file.id, content: "# Plan" });
    const blobs = storage.scope({ type: "resource", resource: { type: "ticket", id: ticket.id } }).files;
    const jobs: string[] = [];
    const signals: string[] = [];
    const reads: string[] = [];
    const read = storage.records.read;
    storage.records.read = async (id) => {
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
      expect(reads).toEqual([storage.records.id(`ticket:${ticket.id}`)]);
      jobs.push(String(input.input.params?.ticketId));
      cleanup = Promise.resolve(cleanupDeletedTicketCommand.run(ctx, { ticketId: ticket.id }));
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
    const storage = createMemoryStorage();
    await storage.migrate(4, async () => {});
    const ticketId = "legacy";
    await storage.collection("tickets").put(ticketId, { id: ticketId, content: "# Legacy" });
    const nativeId = storage.records.id(`ticket:${ticketId}`);
    if (collision) {
      await storage.records.commit({
        operationId: storage.ids.create(),
        edits: [{ recordId: nativeId, replace: { id: ticketId, content: "# Native shadow" } }],
      });
    }
    const gateRecords = storage.collection("timeline.agent-gates");
    const requests = storage.collection("planner-review-requests");
    await gateRecords.put(ticketId, { ticketId });
    await requests.put("request", { id: "request", ticketId });
    const blobs = storage.scope({ type: "resource", resource: { type: "ticket", id: ticketId } }).files;
    await blobs.put({ name: "notes.md", data: new TextEncoder().encode("Legacy ticket notes") });
    const override = { ...storage, canMigrate: async () => false, migrate: async () => {} };
    const [ctx] = makeCommandArgs({
      storage: override,
      params: {},
      overrides: { source: "dashboard", resource: { type: "ticket", id: ticketId } },
    });
    let cleanup: Promise<unknown> | undefined;
    let jobs = 0;
    ctx.automation.enqueue = async ({ input }) => {
      jobs += 1;
      if (edit) await storage.collection("tickets").put(ticketId, { id: ticketId, content: "# Concurrent edit" });
      cleanup = Promise.resolve(
        cleanupDeletedTicketCommand.run(ctx, input.params as Parameters<typeof cleanupDeletedTicketCommand.run>[1]),
      );
      return queuedRun();
    };
    ctx.events.emit = async (_event, payload) => {
      const change = payload as Parameters<typeof reviewRequestCleanupHook.run>[1];
      await reviewRequestCleanupHook.run(ctx as never, change);
      await gateCleanup.run(ctx as never, change);
      return { delivered: 2 };
    };

    await expect(deleteTicketCommand.run(ctx, {})).resolves.toEqual({ id: ticketId });
    await cleanup;

    expect(jobs).toBe(1);
    expect(await storage.collection("tickets").get(ticketId)).toBeUndefined();
    if (collision) expect((await storage.records.read(nativeId)).deleted).toBe(true);
    expect(await gateRecords.get(ticketId)).toBeUndefined();
    expect(await requests.get("request")).toBeUndefined();
    expect(await blobs.list()).toEqual([]);
  });

  test("direct deletion retires a colliding native record before removing the ticket's blobs", async () => {
    const storage = createMemoryStorage();
    await storage.migrate(4, async () => {});
    const ticketId = "legacy";
    await storage.collection("tickets").put(ticketId, { id: ticketId, content: "# Legacy" });
    const nativeId = storage.records.id(`ticket:${ticketId}`);
    await storage.records.commit({
      operationId: storage.ids.create(),
      edits: [{ recordId: nativeId, replace: { id: ticketId, content: "# Native shadow" } }],
    });
    const blobs = storage.scope({ type: "resource", resource: { type: "ticket", id: ticketId } }).files;
    await blobs.put({ name: "notes.md", data: new TextEncoder().encode("Ticket notes") });
    const override = { ...storage, canMigrate: async () => false, migrate: async () => {} };
    await deleteTicketCommand.run(
      ...makeCommandArgs({ storage: override, params: {}, overrides: { resource: { type: "ticket", id: ticketId } } }),
    );

    expect(await storage.collection("tickets").get(ticketId)).toBeUndefined();
    expect((await storage.records.read(nativeId)).deleted).toBe(true);
    expect(await blobs.list()).toEqual([]);
  });

  test("dashboard deletion leaves the ticket live if cleanup cannot be queued", async () => {
    const storage = createMemoryStorage();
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
    const storage = createMemoryStorage();
    const created = await createTicketCommand.run(...makeCommandArgs({ storage, params: { title: "X" } }));
    const file = await createTicketFile({ ...ticketContext(storage), ticketId: created.id, name: "plan.md" });
    await updateTicketFile({ ...ticketContext(storage), ticketId: created.id, fileId: file.id, content: "# Plan" });
    const blobs = storage.scope({ type: "resource", resource: { type: "ticket", id: created.id } }).files;
    expect(await blobs.list()).toHaveLength(1);

    await deleteTicketCommand.run(
      ...makeCommandArgs({ storage, params: {}, overrides: { resource: { type: "ticket", id: created.id } } }),
    );

    expect(await blobs.list()).toEqual([]);
  });
});

describe("direct legacy ticket deletion", () => {
  test.each(["legacy", "T-1"])("retries stored file cleanup for %s", async (ref) => {
    const storage = createMemoryStorage();
    await storage.migrate(4, async () => {});
    const ticketId = "legacy";
    await storage.collection("tickets").put(ticketId, { id: ticketId, content: "# Legacy" });
    const gates = storage.collection("timeline.agent-gates");
    const requests = storage.collection("planner-review-requests");
    await gates.put(ticketId, { ticketId });
    await requests.put("request", { id: "request", ticketId });
    const blobs = storage.scope({ type: "resource", resource: { type: "ticket", id: ticketId } }).files;
    await blobs.put({ name: "notes.md", data: new TextEncoder().encode("Ticket notes") });
    let fail = true;
    const override = {
      ...storage,
      canMigrate: async () => false,
      migrate: async () => {},
      scope: (scope: Parameters<typeof storage.scope>[0]) => {
        const scoped = storage.scope(scope);
        if (scope.type !== "resource") return scoped;
        return {
          ...scoped,
          files: {
            ...scoped.files,
            delete: async (id: string) => {
              if (fail) throw new Error("Temporary file deletion failure");
              return scoped.files.delete(id);
            },
          },
        };
      },
    };
    seedTicketIdentity(override, { id: ticketId, shorthand: "T-1" });
    const [ctx] = makeCommandArgs({ storage: override, params: {}, overrides: { source: "cli" } });
    const params = { id: ref } as never;
    ctx.events.emit = async (_event, payload) => {
      const change = payload as Parameters<typeof reviewRequestCleanupHook.run>[1];
      await reviewRequestCleanupHook.run(ctx as never, change);
      await gateCleanup.run(ctx as never, change);
      return { delivered: 2 };
    };

    await expect(deleteTicketCommand.run(ctx, params)).rejects.toThrow("Temporary file deletion failure");
    expect(await storage.collection("tickets").get(ticketId)).toBeUndefined();
    fail = false;
    await expect(deleteTicketCommand.run(ctx, params)).resolves.toEqual({ id: ticketId });

    expect(await gates.get(ticketId)).toBeUndefined();
    expect(await requests.get("request")).toBeUndefined();
    expect(await blobs.list()).toEqual([]);
  });
});
