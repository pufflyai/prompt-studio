import { expect, test } from "bun:test";
import { sessionReadsFixture } from "./session-reads.fixture";

const setup = async () => {
  const f = await sessionReadsFixture();
  const { base } = f;
  const snapshots = base.state.manager.core.historySnapshots({ identity: base.identity, projectWork: base.work });
  return {
    f,
    base,
    snapshots,
    close: async () => {
      await snapshots.close();
      await f.close();
    },
  };
};
test("remote sync snapshots keep device membership and omit this device, deleted rows and unrelated files", async () => {
  const { f, base, snapshots, close } = await setup();
  try {
    await f.session("theirs", { workspaceId: "template" });
    await f.session("mine", { deviceId: "receiver" });
    await base.snapshot("remote");
    await base.snapshot("deleted", { deletedAt: new Date().toISOString() });
    await base.snapshot("private", { principal: { managerOrigin: "https://another.example", accountId: "alice" } });
    await base.snapshot("other", { project: "q" });
    const page = await snapshots.fullState("p");
    expect(page.sessions).toMatchObject([{ id: "theirs", device: { id: "sender" } }]);
    expect(page.workspaces.map((row) => row.id).sort()).toEqual(["remote", "template"]);
    expect(page.workspace_sessions).toMatchObject([
      { workspace_id: "template", session_id: "theirs", device: { id: "sender" } },
    ]);
    expect((await snapshots.fullState()).workspaces.map((row) => row.id).sort()).toEqual([
      "other",
      "remote",
      "template",
    ]);
    expect(base.runtimeReads).toBe(0);
  } finally {
    await close();
  }
  await expect(snapshots.fullState()).rejects.toThrow("closed");
});
test("a private snapshot cannot cross an account change while the related rows are loading", async () => {
  const { base, snapshots, close } = await setup();
  const released = Promise.withResolvers<void>();
  try {
    await base.snapshot("before");
    const history = base.state.manager.core.history;
    const entered = Promise.withResolvers<void>();
    const original = history.readHistoryAnchors;
    history.readHistoryAnchors = async (...args) => {
      const anchors = await original(...args);
      entered.resolve();
      await released.promise;
      return anchors;
    };
    const pending = snapshots.fullState("p");
    await entered.promise;
    const held = base.holdStatus("other");
    held.release();
    await base.identity.read();
    released.resolve();
    expect(await pending).toEqual({ sessions: [], workspaces: [], workspace_sessions: [] });
    expect(await snapshots.fullState()).toEqual({ sessions: [], workspaces: [], workspace_sessions: [] });
  } finally {
    released.resolve();
    await close();
  }
});

test("sync follows a fully local first page and refuses a change to an earlier project during the last page", async () => {
  const { base, snapshots, close } = await setup();
  try {
    const original = await base.snapshot("remote");
    for (let i = 0; i < 101; i++) {
      const current = await base.snapshot(`mine-${i}`, { device: "receiver" });
      await current.put({ ...current.value, updatedAt: "2034-01-01T00:00:00.000Z" });
    }
    expect(await snapshots.workspaces("p")).toMatchObject([{ id: "remote" }]);
    await base.snapshot("later", { project: "q" });
    const history = base.state.manager.core.history;
    const read = history.readHistoryAnchors;
    let changed = false;
    history.readHistoryAnchors = async (...args) => {
      if (args[0].projectId === "q" && !changed) {
        changed = true;
        await original.put({ ...original.value, row: { ...original.value.row, name: "updated" } });
      }
      return read(...args);
    };
    await expect(snapshots.fullState()).rejects.toThrow("model_read_stale");
    expect((await snapshots.workspaces("p"))[0]?.name).toBe("updated");
  } finally {
    await close();
  }
});
