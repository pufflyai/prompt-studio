import { expect, test } from "bun:test";
import { openSqliteDatabase } from "../db/connection.sqlite";
import { createSqliteCoreServices } from "../sqlite-services/core-services";
import { createSqliteFilesAppService } from "./files";
import { createSqliteSessionLocalService } from "./sessions-local";

const historyOwner = { managerOrigin: "https://manager.example", accountId: "alice" };

test("file updates serialize byte writers and capture matching transcript metadata in the session revision", async () => {
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  try {
    const local = createSqliteCoreServices(connection.db);
    local.projects.create({ id: "p", name: "Project" });
    local.files.insert({
      id: "f",
      project_id: "p",
      file_name: "transcript",
      file_kind: "session_messages",
      storage_path: "files/f",
      size_bytes: 1,
      hash: "a".repeat(64),
    });
    const sessions = createSqliteSessionLocalService(connection.db);
    await sessions.create({ id: "s", project_id: "p", title: "Session", agent: "test" });
    await sessions.update("s", { session_file_id: "f" });
    const first = local.history.pending()[0]!;
    const service = createSqliteFilesAppService(connection.db, {
      runWithFileReferences: async (_projectId, _fileId, run) => run(false),
    });
    const entered = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let nextWriter = false;
    const stamp = new Date().toISOString();
    const writing = service.updateMetadata(
      "f",
      { size_bytes: 2, hash: "b".repeat(64), updated_at: stamp },
      async () => {
        entered.resolve();
        await release.promise;
      },
    );
    await entered.promise;
    const next = service.updateMetadata("f", { size_bytes: 3, hash: "c".repeat(64), updated_at: stamp }, () => {
      nextWriter = true;
    });
    await Promise.resolve();
    expect(nextWriter).toBe(false);
    release.resolve();
    await Promise.all([writing, next]);
    expect(local.history.capture("session", "s", first.revision, historyOwner)).toBeNull();
    const change = local.history.pending()[0]!;
    const captured = local.history.capture("session", "s", change.revision, historyOwner)!;
    if (captured.kind !== "session") throw new Error("Wrong source");
    expect(captured.transcript).toEqual({ path: "files/f", sha256: "c".repeat(64), byteLength: 3 });
    await expect(service.remove("f")).rejects.toThrow("in use");
  } finally {
    connection.close();
  }
});
