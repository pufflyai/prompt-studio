import { expect, test } from "bun:test";
import { createSharedStorageFixture } from "./extension-storage.fixture";
import { createPersonalHistoryIndex } from "./personal-history-index";
import { queryPersonalSessions, queryPersonalWorkspaces } from "./personal-history-queries";

test("private workspace cursors and linked sessions retain the signed-in device scope", async () => {
  const f = await createSharedStorageFixture();
  try {
    const project = f.projectAId;
    const owner = { workbenchId: project, extensionId: "private-example" };
    const login = { accountId: "account", deviceId: "local" };
    const anchor = { extensionId: "example.store", projectId: project, type: "item", id: "a" };
    const common = { project_id: project, device: { ownerId: login.accountId, id: "other" }, archived: false };
    const deltas = [
      { kind: "workspaces", id: "a", value: { ...common, id: "a", anchors_json: [anchor] } },
      { kind: "workspaces", id: "b", value: { ...common, id: "b" } },
      { kind: "sessions", id: "s", value: { ...common, id: "s", created_at: "2026-01-01T00:00:00.000Z" } },
      { kind: "workspace_sessions", id: "link", value: { ...common, workspace_id: "a", session_id: "s" } },
    ];
    await createPersonalHistoryIndex(f.db).apply(
      owner,
      "cursor",
      deltas.map((row) => ({ ...row, deviceId: "other" })),
    );
    const first = await queryPersonalWorkspaces(f.db, owner, login, { limit: 1 });
    expect(first.rows[0]?.id).toBe("a");
    expect(first.nextCursor).toBeTruthy();
    const second = await queryPersonalWorkspaces(f.db, owner, login, { limit: 1, cursor: first.nextCursor! });
    expect(second.rows.map((row) => row.id)).toEqual(["b"]);
    const linked = await queryPersonalSessions(f.db, owner, login, { anchor, includeWorkspaceAnchors: true });
    expect(linked.rows.map((row) => row.id)).toEqual(["s"]);
    expect(
      (
        await queryPersonalSessions(
          f.db,
          owner,
          { ...login, accountId: "someone-else" },
          { anchor, includeWorkspaceAnchors: true },
        )
      ).rows,
    ).toEqual([]);
  } finally {
    await f.close();
  }
});
