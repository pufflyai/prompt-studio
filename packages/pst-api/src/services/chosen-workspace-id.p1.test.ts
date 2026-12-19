import { expect, test } from "bun:test";
import { createSqliteWorkspacesAppService } from "pstdio-db/sqlite";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";
import { CreationIdConflict } from "./creation-id";
import { createWorkspaceService } from "./workspace-service";

test("concurrent chosen workspace IDs admit only the winner's Records anchors and lifecycle effects", async () => {
  const state = createSqliteRecordsFixture();
  const release = Promise.withResolvers<void>();
  try {
    const owner = { projectId: "p", ownerId: "test.tickets" };
    await state.records.registerKinds({ ...owner, kinds: { ticket: { refs: "links" } } });
    const records = state.records.forOwner(owner);
    await records.commit({
      operationId: "tickets",
      edits: [
        { id: "one", kind: "ticket", replace: {} },
        { id: "two", kind: "ticket", replace: {} },
      ],
    });
    const entered = Promise.withResolvers<void>();
    const validations: string[] = [];
    const created: string[] = [];
    const eventBus = new EventBus();
    const cleanupFailures: unknown[] = [];
    const repairs: unknown[] = [];
    const raw = createSqliteWorkspacesAppService(state.connection.db, state.core.links, {
      onCleanupError: (error) => {
        cleanupFailures.push(error);
      },
      onRepaired: (changes) => {
        repairs.push(...changes);
      },
    });
    const service = createWorkspaceService({
      workspacesDb: raw,
      sessionsDb: { get: async (id) => state.local.sessions.get(id) },
      eventBus,
      validateCreatedAnchors: async (_, anchors) => {
        validations.push(anchors[0]!.id);
        entered.resolve();
        await release.promise;
      },
      onCreated: (workspace) => {
        created.push(workspace.id);
      },
    });
    const id = crypto.randomUUID();
    const create = (ticket: string) =>
      service.create({
        id,
        project_id: "p",
        shorthand_base: "P",
        name: ticket,
        anchors: [{ type: "ticket", id: ticket, projectId: "p", extensionId: owner.ownerId }],
      });
    const first = create("one");
    await entered.promise;
    const second = create("two");
    release.resolve();
    const results = await Promise.allSettled([first, second]);
    expect(results[0]!.status).toBe("fulfilled");
    expect(results[1]).toMatchObject({ status: "rejected", reason: expect.any(CreationIdConflict) });
    expect(validations).toEqual(["one"]);
    expect(created).toEqual([id]);
    expect(eventBus.getSince(0).filter((event) => event.table === "workspaces" && event.op === "set")).toHaveLength(1);
    expect(await records.refs("two", { dir: "out" })).toEqual([]);
    expect(cleanupFailures).toEqual([]);
    expect(repairs).toEqual([]);
    await state.restart();
    expect(state.local.workspaces.get(id)?.name).toBe("one");
    expect(await state.core.links.readAnchors("workspace", "p", id)).toEqual([
      { type: "ticket", id: "one", projectId: "p", extensionId: owner.ownerId, role: "context" },
    ]);
  } finally {
    release.resolve();
    await state.close();
  }
});
