import { expect, test } from "bun:test";
import { historyReferenceId } from "./references";
import { sessionReadsFixture } from "./session-reads.fixture";

const setup = async () => {
  const f = await sessionReadsFixture();
  const { base } = f;
  const lists = base.state.manager.core.historyLists({ identity: base.identity, projectWork: base.work });
  return {
    f,
    base,
    lists,
    close: async () => {
      await lists.close();
      await f.close();
    },
  };
};
test("remote workspace pages share the host cursor and filter archived and deleted values before limiting", async () => {
  const { base, lists, close } = await setup();
  try {
    await base.snapshot("a", { device: "receiver" });
    await base.snapshot("b", { archived: true });
    await base.snapshot("c", { deletedAt: new Date().toISOString() });
    await base.snapshot("d", { shorthand: "W-4" });
    await base.snapshot("e", { shorthand: "W-5" });
    const first = await lists.queryWorkspaces("p", { limit: 1 });
    expect(first.rows.map((row) => row.id)).toEqual(["d"]);
    expect(first.nextCursor).toBeTruthy();
    const second = await lists.queryWorkspaces("p", { cursor: first.nextCursor!, limit: 1 });
    expect(second.rows.map((row) => row.id)).toEqual(["e"]);
    expect(second.nextCursor).toBeNull();
    expect((await lists.queryWorkspaces("p", { shorthand: "W-5" })).rows).toMatchObject([{ id: "e" }]);
    expect((await lists.queryWorkspaces("p", { includeArchived: true })).rows.map((row) => row.id)).toEqual([
      "b",
      "d",
      "e",
    ]);
    expect((await lists.queryWorkspaces("p", { anchors: [] })).rows).toEqual([]);
  } finally {
    await close();
  }
});

test("remote session pages filter literal title, status, workspace and id before limiting, with stable ties", async () => {
  const { f, base, lists, close } = await setup();
  try {
    const when = "2026-01-03T00:00:00.000Z";
    for (const id of ["a", "b", "c"]) {
      const { records, sessionId } = await f.session(id, { workspaceId: "template" });
      await records.commit({
        operationId: `sort-${id}`,
        edits: [
          {
            id: sessionId,
            kind: "history-session",
            set: {
              "/row/created_at": when,
              "/row/updated_at": when,
              "/row/title": id === "a" ? "Test" : "TEST 30%",
              "/row/status": "completed",
              "/row/agent": "example",
              "/row/last_request_ended": id === "a" ? "2026-01-09T00:00:00.000Z" : null,
            },
          },
        ],
      });
    }
    await f.session("local", { deviceId: "receiver" });
    const first = await lists.querySessions("p", {
      search: "TeSt 30%",
      agent: "example",
      workspaceId: "template",
      limit: 1,
    });
    expect(first.rows.map((row) => row.id)).toEqual(["c"]);
    const second = await lists.querySessions("p", { cursor: first.nextCursor!, limit: 1, search: "%" });
    expect(second.rows.map((row) => row.id)).toEqual(["b"]);
    expect(second.nextCursor).toBeNull();
    expect(
      (await lists.querySessions("p", { ids: ["a", "b"], orderBy: "lastActivity", status: ["completed"] })).rows.map(
        (row) => row.id,
      ),
    ).toEqual(["a", "b"]);
    expect((await lists.querySessions("p", { createdFrom: "2026-01-04" })).rows).toEqual([]);
    expect((await lists.querySessions("p", { limit: 1 }, { unpaged: true })).rows).toHaveLength(3);
    expect(base.runtimeReads).toBe(0);
  } finally {
    await close();
  }
});

test("remote pages skip nonmatching title windows and reject a replaced snapshot during hydration", async () => {
  const { f, base, lists, close } = await setup();
  try {
    for (const id of ["needle", "skip1", "skip2", "skip3"]) await f.session(id);
    expect((await lists.querySessions("p", { search: "needle", limit: 1 })).rows).toMatchObject([{ id: "needle" }]);
    expect((await lists.querySessions("p", { ids: [] })).rows).toEqual([]);
    const old = await base.snapshot("remote");
    const history = base.state.manager.core.history;
    const read = history.readHistoryAnchors;
    history.readHistoryAnchors = async (...args) => {
      await old.put({ ...old.value, row: { ...old.value.row, name: "updated" } });
      return read(...args);
    };
    await expect(lists.queryWorkspaces("p")).rejects.toThrow("model_read_stale");
  } finally {
    await close();
  }
});

test("remote resource filters use only the workspace on the referenced device and account", async () => {
  const { f, base, lists, close } = await setup();
  try {
    await f.session("same", { workspaceId: "template" });
    await f.session("other", { workspaceId: "template", deviceId: "elsewhere" });
    const { records } = base.state.manager;
    const owner = { projectId: "p", ownerId: "example.notes" };
    const anchor = { projectId: "p", extensionId: owner.ownerId, type: "note", id: "a" };
    await records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    await records.forOwner(owner).commit({
      operationId: "linked",
      edits: [
        {
          id: "a",
          kind: "note",
          replace: {
            links: {
              "context:workspace:template": { localTarget: { type: "workspace", id: "template" }, fromItem: true },
            },
          },
        },
      ],
    });
    const linked = () => lists.queryWorkspaces("p", { anchors: [anchor] });
    expect((await linked()).rows).toEqual([]);
    const shared = records.forOwner({ projectId: "p", ownerId: "core" });
    const id = historyReferenceId("workspace", "template");
    const publish = (ownerId: string) =>
      shared.commit({
        operationId: crypto.randomUUID(),
        edits: [
          {
            kind: "history-reference",
            id,
            replace: { type: "workspace", id: "template", device: { ownerId, id: "sender", name: "Laptop" } },
          },
        ],
      });
    await publish("someone-else");
    expect((await linked()).rows).toEqual([]);
    await publish("alice");
    expect((await linked()).rows.map((row) => row.device.id)).toEqual(["sender"]);
    expect((await lists.querySessions("p", { anchor })).rows).toEqual([]);
    expect(
      (await lists.querySessions("p", { anchor, includeWorkspaceAnchors: true })).rows.map((row) => row.id),
    ).toEqual(["same"]);
    expect((await lists.queryWorkspaces("p", { anchors: [{ ...anchor, projectId: "foreign" }] })).rows).toEqual([]);
    const history = base.state.manager.core.history;
    const original = history.readHistoryAnchors;
    history.readHistoryAnchors = async (...args) => {
      const anchors = await original(...args);
      await publish("reassigned");
      return anchors;
    };
    await expect(linked()).rejects.toThrow("model_read_stale");
  } finally {
    await close();
  }
});
