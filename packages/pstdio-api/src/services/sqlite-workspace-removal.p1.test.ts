import { expect, spyOn, test } from "bun:test";
import { createSqliteWorkspacesAppService } from "pstdio-db/sqlite";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";

const services = (state: ReturnType<typeof createSqliteRecordsFixture>) => {
  const failures: unknown[] = [];
  const repaired: unknown[] = [];
  const workspaces = createSqliteWorkspacesAppService(state.connection.db, state.core.links, {
    onCleanupError: (error) => {
      failures.push(error);
    },
    onRepaired: (changes) => {
      repaired.push(...changes);
    },
  });
  return { workspaces, failures, repaired };
};
const linkedWorkspace = async (state: ReturnType<typeof createSqliteRecordsFixture>) => {
  const input = services(state);
  const owner = { projectId: "p", ownerId: "example.notes" };
  await state.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
  await state.records.forOwner(owner).commit({
    operationId: "workspace-note",
    edits: [{ id: "note", kind: "note", replace: { title: "Retained note" } }],
  });
  const workspace = await input.workspaces.createStandalone({ project_id: "p", name: "Linked" });
  await state.core.links.add({ type: "workspace", id: workspace.id, projectId: "p", extensionId: "pstdio" }, [
    { type: "note", id: "note", projectId: "p", extensionId: "example.notes", role: "context" },
  ]);
  await state.records.forOwner(owner).commit({
    operationId: "incoming-workspace",
    edits: [
      {
        id: "note",
        kind: "note",
        set: {
          "/links": {
            [`context:workspace:${workspace.id}`]: {
              localTarget: { type: "workspace", id: workspace.id },
              fromItem: true,
              fromTarget: true,
            },
          },
        },
      },
    ],
  });
  return { input, workspace, owner };
};

test("SQLite workspace deletion clears both logical link directions after its source and repair receipt commit", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const { input, workspace, owner } = await linkedWorkspace(state);
    expect(await state.core.links.readAnchors("workspace", "p", workspace.id, { includeIncoming: true })).toHaveLength(
      1,
    );
    const removed = await input.workspaces.softDelete(workspace.id);
    expect(removed?.workspace.deleted_at).toBeString();
    expect(removed?.workspace.archived).toBe(true);
    expect(removed?.changes.length).toBeGreaterThan(0);
    expect(await state.core.links.readAnchors("workspace", "p", workspace.id, { includeIncoming: true })).toEqual([]);
    expect(await state.records.forOwner(owner).get("note")).toBeDefined();
    expect(await state.records.forOwner(owner).refs("note", { dir: "out" })).toEqual([]);
    expect(state.local.history.pending().find(({ id }) => id === workspace.id)?.deleted).toBe(true);
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
    expect(input.failures).toEqual([]);
    expect(await input.workspaces.softDelete(workspace.id)).toBeNull();
  } finally {
    await state.close();
  }
});

test("SQLite workspace cleanup survives a failed Records write and repairs after reopen", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const { input, workspace, owner } = await linkedWorkspace(state);
    spyOn(state.core.links, "removeResource").mockRejectedValue(new Error("Records cleanup interrupted"));
    expect((await input.workspaces.softDelete(workspace.id))?.workspace.deleted_at).toBeString();
    expect(input.failures).toHaveLength(1);
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toHaveLength(1);
    await state.restart();
    const next = services(state);
    await next.workspaces.recoverResourceRemovals();
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
    expect(await state.records.forOwner(owner).refs("note", { dir: "out" })).toEqual([]);
    expect(next.repaired.length).toBeGreaterThan(0);
  } finally {
    await state.close();
  }
});

test("a failed workspace cleanup receipt rolls back the deletion and history revision", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const { input, workspace } = await linkedWorkspace(state);
    const before = state.local.history.pending();
    state.connection.sqlite.exec(
      "CREATE TEMP TRIGGER fail_workspace_receipt BEFORE INSERT ON meta WHEN new.key >= 'resource:removal:' AND new.key < 'resource:removal;' BEGIN SELECT RAISE(ABORT, 'receipt interrupted'); END",
    );
    await expect(input.workspaces.softDelete(workspace.id)).rejects.toThrow("receipt interrupted");
    expect((await input.workspaces.get(workspace.id))?.deleted_at).toBeNull();
    expect(state.local.history.pending()).toEqual(before);
    expect(await state.core.links.readAnchors("workspace", "p", workspace.id, { includeIncoming: true })).toHaveLength(
      1,
    );
    expect(state.local.resourceRemovals.pending({ limit: 200 })).toEqual([]);
  } finally {
    await state.close();
  }
});

test("concurrent chosen workspace identities refuse the duplicate before admission effects", async () => {
  const state = createSqliteRecordsFixture();
  const release = Promise.withResolvers<void>();
  let settled: Promise<PromiseSettledResult<unknown>[]> | undefined;
  try {
    const { workspaces } = services(state);
    const entered = Promise.withResolvers<void>();
    let admissions = 0;
    const input = { id: "00000000-0000-8000-8000-000000000001", project_id: "p", name: "Chosen" };
    const beforeInsert = async () => {
      admissions++;
      entered.resolve();
      await release.promise;
    };
    settled = Promise.allSettled([
      workspaces.createStandalone(input, beforeInsert),
      workspaces.createStandalone(input, beforeInsert),
    ]);
    await entered.promise;
    release.resolve();
    const result = await settled;
    expect(result.map(({ status }) => status)).toEqual(["fulfilled", "rejected"]);
    expect(admissions).toBe(1);
    expect((await workspaces.get(input.id))?.name).toBe("Chosen");
  } finally {
    release.resolve();
    await settled;
    await state.close();
  }
});
