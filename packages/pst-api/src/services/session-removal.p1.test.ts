import { expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { sql } from "drizzle-orm";
import { createDb, createFilesDBService, createProjectsDBService, createSessionsDBService } from "pst-db";
import { createFilesStorageService } from "pst-storage";
import { EventBus } from "../features/sync/event-bus";
import { expectRejection } from "../test-utils/expect-rejection";
import { createFileService } from "./file-service";
import { createSessionService } from "./session-service";

test("a failed database commit restores the checkpoint bytes and emits no removal", async () => {
  const root = mkdtempSync(join(tmpdir(), "session-removal-rollback-"));
  const { db, close } = await createDb({ path: ":memory:" });
  try {
    const bus = new EventBus();
    const raw = createSessionsDBService(db);
    const service = createSessionService({ sessionsDb: raw, eventBus: bus });
    const files = createFileService({
      filesDBService: createFilesDBService(db),
      filesStorageService: createFilesStorageService(root),
      eventBus: bus,
    });
    const project = await createProjectsDBService(db).create({ name: "Rollback" });
    const session = await raw.create({
      project_id: project.id,
      title: "Keep history",
      agent: "test",
      status: "completed",
    });
    const file = await files.upload({
      project_id: project.id,
      file_name: "history.json",
      file_kind: "session_messages",
      data: Buffer.from("[]"),
    });
    await raw.update(session.id, { session_file_id: file.id });
    // A deferred reference fails at COMMIT, after the file operation has run.
    await db.execute(
      sql`CREATE TABLE held_session (session_id TEXT REFERENCES sessions(id) DEFERRABLE INITIALLY DEFERRED)`,
    );
    await db.execute(sql`INSERT INTO held_session VALUES (${session.id})`);
    const removals: unknown[] = [];
    bus.subscribe((event) => removals.push(event));
    await expectRejection(service.remove(session.id, files)).toThrow("FOREIGN KEY constraint failed");
    expect((await raw.get(session.id))?.session_file_id).toBe(file.id);
    expect(await files.get(file.id)).not.toBeNull();
    expect(readFileSync(file.storage_path, "utf8")).toBe("[]");
    expect(removals).toEqual([]);
  } finally {
    await close();
    rmSync(root, { recursive: true, force: true });
  }
});
