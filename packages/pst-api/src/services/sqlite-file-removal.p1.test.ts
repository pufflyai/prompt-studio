import { expect, spyOn, test } from "bun:test";
import { join } from "node:path";
import { createSqliteFilesAppService } from "pstdio-db/sqlite";
import { createFilesStorageService } from "pstdio-storage";
import { EventBus } from "../features/sync/event-bus";
import { createSqliteRecordsFixture } from "../test-utils/sqlite-records.fixture";
import { createFileService } from "./file-service";

const services = (state: ReturnType<typeof createSqliteRecordsFixture>) => {
  const raw = createSqliteFilesAppService(state.connection.db, state.core.links);
  const storage = createFilesStorageService(join(state.home, "storage"));
  const removals = storage.fileRemovals(raw.authority);
  spyOn(storage, "fileRemovals").mockReturnValue(removals);
  const events = new EventBus();
  const files = createFileService({ filesDBService: raw, filesStorageService: storage, eventBus: events });
  return { files, removals, events };
};

test("SQLite file deletion retains readable bytes while preparing and preserves a concurrent Records reference", async () => {
  const state = createSqliteRecordsFixture();
  const release = Promise.withResolvers<void>();
  let pending: Promise<unknown> | undefined;
  try {
    const input = services(state);
    const file = await input.files.upload({
      project_id: "p",
      file_name: "shared.txt",
      file_kind: "attachment",
      data: Buffer.from("keep me"),
    });
    const entered = Promise.withResolvers<void>();
    const prepare = input.removals.prepare;
    spyOn(input.removals, "prepare").mockImplementation(async (...args) => {
      const prepared = await prepare(...args);
      entered.resolve();
      await release.promise;
      return prepared;
    });
    const removing = input.files.remove(file.id);
    pending = removing;
    void removing.catch(entered.reject);
    // Both old and new staging paths must reach this barrier, so a failed assertion cannot hang.
    const stage = input.removals.stage;
    spyOn(input.removals, "stage").mockImplementation(async (...args) => {
      const prepared = await stage(...args);
      entered.resolve();
      await release.promise;
      return prepared;
    });
    await entered.promise;
    expect(await Bun.file(file.storage_path).text()).toBe("keep me");
    const owner = { projectId: "p", ownerId: "example.notes" };
    await state.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    await state.records.forOwner(owner).commit({
      operationId: "generic-file-ref",
      edits: [
        {
          id: "note",
          kind: "note",
          replace: {
            links: { [`context:file:${file.id}`]: { localTarget: { type: "file", id: file.id }, fromItem: true } },
          },
        },
      ],
    });
    release.resolve();
    await expect(removing).rejects.toThrow("in use");
    expect(await input.files.get(file.id)).not.toBeNull();
    expect(await Bun.file(file.storage_path).text()).toBe("keep me");
    expect(await state.core.links.hasFileReferences("p", file.id)).toBe(true);
    expect(input.events.getSince(1).some((event) => event.op === "delete")).toBe(false);
  } finally {
    release.resolve();
    await pending?.catch(() => {});
    await state.close();
  }
});

test("unreferenced SQLite files commit metadata before unlinking their retained bytes", async () => {
  const state = createSqliteRecordsFixture();
  try {
    const input = services(state);
    const file = await input.files.upload({
      project_id: "p",
      file_name: "unused.txt",
      file_kind: "attachment",
      data: Buffer.from("remove me"),
    });
    const prepare = input.removals.prepare;
    let prepared = false;
    spyOn(input.removals, "prepare").mockImplementation(async (...args) => {
      const handle = await prepare(...args);
      prepared = true;
      expect(await input.files.get(file.id)).not.toBeNull();
      expect(await Bun.file(file.storage_path).text()).toBe("remove me");
      return handle;
    });
    input.events.subscribe((event) => {
      if (event.op === "delete") expect(state.local.files.get(file.id)).toBeNull();
    });
    expect(await input.files.remove(file.id)).toBe(true);
    expect(prepared).toBe(true);
    expect(await input.files.get(file.id)).toBeNull();
    expect(await Bun.file(file.storage_path).exists()).toBe(false);
  } finally {
    await state.close();
  }
});
