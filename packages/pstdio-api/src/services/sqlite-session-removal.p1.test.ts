import { expect, test } from "bun:test";
import { join } from "node:path";
import { createSqliteFilesAppService } from "pstdio-db/sqlite";
import { createFilesStorageService } from "pstdio-storage";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";
import { createFileService } from "./file-service";

test("preparing a SQLite checkpoint removal retains its readable source until the final metadata decision", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const files = createFileService({
      filesDBService: createSqliteFilesAppService(state.connection.db),
      filesStorageService: createFilesStorageService(join(state.home, "storage")),
      eventBus: new EventBus(),
    });
    const file = await files.upload({
      project_id: "p",
      file_name: "transcript.json",
      file_kind: "session_messages",
      data: Buffer.from("saved transcript"),
    });
    const preparation = await files.prepareRemoval(file, { retainSourceUntilCommit: true });
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
    await preparation.rollback();
    expect(await files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("saved transcript");
  } finally {
    await state.close();
  }
});
