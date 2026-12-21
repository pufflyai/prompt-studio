import { expect } from "bun:test";
import { readFileSync } from "node:fs";
import { sql } from "drizzle-orm";
import { createFilesStorageService } from "pst-storage";
import { EventBus } from "../features/sync/event-bus";
import { expectRejection } from "../test-utils/expect-rejection";
import { createFileService } from "./file-service";
import { testLocalServices } from "./local-services.test-fixture";
import { createSessionService } from "./session-service";

testLocalServices(
  "a failed database commit restores the checkpoint bytes and emits no removal",
  async (store, root) => {
    const bus = new EventBus();
    const raw = store.sessions;
    const service = createSessionService({ sessionsDb: raw, eventBus: bus });
    const files = createFileService({
      filesDBService: store.files,
      filesStorageService: createFilesStorageService(root),
      eventBus: bus,
    });
    const project = await store.projects.create({ name: "Rollback" });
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
    if ("sqlite" in store) {
      // Defer the failure until COMMIT, after file removal has been staged.
      store.sqlite.exec(`CREATE TEMP TABLE parents (id INTEGER PRIMARY KEY);
        CREATE TEMP TABLE children (parent INTEGER REFERENCES parents(id) DEFERRABLE INITIALLY DEFERRED);
        CREATE TEMP TRIGGER reject_session_removal AFTER DELETE ON sessions
        BEGIN INSERT INTO children (parent) VALUES (1); END;`);
    } else {
      const { db } = store;
      await db.execute(
        sql`CREATE FUNCTION reject_session_removal() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Commit rejected'; END $$`,
      );
      await db.execute(
        sql`CREATE CONSTRAINT TRIGGER reject_session_removal AFTER DELETE ON sessions DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION reject_session_removal()`,
      );
    }
    const removals: unknown[] = [];
    bus.subscribe((event) => removals.push(event));
    await expectRejection(service.remove(session.id, files)).toThrow(
      "sqlite" in store ? "FOREIGN KEY constraint failed" : "Commit rejected",
    );
    expect((await raw.get(session.id))?.session_file_id).toBe(file.id);
    expect(await files.get(file.id)).not.toBeNull();
    expect(readFileSync(file.storage_path, "utf8")).toBe("[]");
    expect(removals).toEqual([]);
  },
);
