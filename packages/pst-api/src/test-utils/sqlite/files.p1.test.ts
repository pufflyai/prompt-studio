import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { closeBackendWorkers, stopExtensionPreparation } from "pst-extensions";
import { createExtensionBlobsApi } from "../../features/extensions/command-environment/blobs";
import { createCommandProject } from "./command-host.fixture";
import { openDispatch } from "./dispatch.fixture";
import { createProject, openProject } from "./planner-host.fixture";

const data = (body: string) => ({ name: "notes.md", data: new TextEncoder().encode(body), mimeType: "text/markdown" });

test("scoped SDK uploads, edits and deletion share verified immutable bytes across reopen", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-files-"));
  try {
    await createProject(root, 2, "local");
    const connect = () => {
      const app = openProject(root, "local");
      const { storage } = app.connect("p", "pstdio.planner");
      const forTicket = (id: string) => storage.scope({ type: "resource", resource: { id, type: "ticket" } }).files;
      return {
        files: forTicket("row-0"),
        other: forTicket("row-1"),
        storage,
        app,
        [Symbol.dispose]: () => app[Symbol.dispose](),
      };
    };
    let id: string;
    {
      using host = connect();
      const { files, other, storage, app } = host;
      const service = app.dependencies.extensionFileService;
      const ref = {
        project_id: "p",
        extension_instance_id: "pstdio.planner",
        scope_type: "resource",
        scope_id: "row-0",
      };
      const abort = new AbortController();
      const stream = new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(data("partial").data);
          abort.abort(Error("cancelled"));
        },
      });
      await expect(
        service.upload({ ...ref, file_name: "notes.md", data: stream, signal: abort.signal }),
      ).rejects.toThrow("cancelled");
      expect(await files.list()).toEqual([]);
      const file = await files.put(data("first"));
      const get = { ...ref, file_id: file.id };
      expect(await service.getOwnedFile({ ...get, project_id: "other" })).toBeNull();
      expect(await service.getOwnedFile({ ...get, extension_instance_id: "other" })).toBeNull();
      id = file.id;
      expect(await files.list()).toEqual([file]);
      expect(await other.list()).toEqual([]);
      expect(await storage.files.list()).toEqual([]);
      expect(await other.get(id)).toEqual(file);
      const duplicate = await other.put(data("first"));
      expect(duplicate.hash).toEqual(file.hash);
      const editor = app.editFile("row-0", new AbortController().signal);
      const staged = await editor.extensionFileService.update({
        ...get,
        file_name: "before.md",
        data: Buffer.from("stale"),
      });
      expect(staged?.hash).not.toBe(file.hash);
      expect(await files.get(id)).toEqual(file);
      const version = await files.update(id, data("written ✓"));
      const parent = await storage.records.read(storage.records.id("ticket:row-0"));
      const store = await editor.extensionStorageService.open({
        owner: { workbenchId: "p", extensionId: "pstdio.planner" },
      });
      if (!("scopedRecords" in store)) throw Error("Missing records");
      await expect(
        store.scopedRecords("project", "p").commitIfCurrent({
          operationId: "old",
          edits: [{ recordId: parent.recordId, expectedRevision: parent.revision, replace: parent.value }],
        }),
      ).rejects.toThrow("Owner changed");
      expect(await storage.records.outcome("old")).toBeUndefined();
      const wrong = app.editFile("row-0", new AbortController().signal);
      await wrong.extensionFileService.update({ ...get, file_name: "notes.md", data: Buffer.from("other") });
      const selected = await wrong.extensionStorageService.open({
        owner: { workbenchId: "p", extensionId: "pstdio.planner" },
      });
      if (!("scopedRecords" in selected)) throw Error("Missing records");
      await expect(
        selected.scopedRecords("project", "p").commitIfCurrent({
          operationId: "wrong",
          edits: [
            {
              recordId: parent.recordId,
              expectedRevision: parent.revision,
              replace: { ...(parent.value as object), title: "unrelated" },
            },
          ],
        }),
      ).rejects.toThrow("Unexpected file edit");
      expect(await storage.records.read(parent.recordId)).toEqual(parent);
      expect(version.id).toBe(id);
      expect(version.hash).not.toEqual(file.hash);
      expect(await other.getBytes(duplicate.id)).toEqual(data("first").data);
      app.work.freeze("p");
      await expect(files.update(id, data("frozen"))).rejects.toThrow("removing");
      app.work.release("p");
      expect(await files.get(id)).toEqual(version);
    }
    {
      using host = connect();
      expect(await host.files.getBytes(id)).toEqual(data("written ✓").data);
      await host.files.delete(id);
      expect(await host.files.list()).toEqual([]);
    }
    using host = connect();
    expect(await host.files.get(id)).toBeUndefined();
    expect(await host.other.list()).toHaveLength(1);
    const [file] = await host.other.list();
    const version = readdirSync(root, { recursive: true, encoding: "utf8" }).find((p) =>
      p.endsWith(Buffer.from(file!.hash!).toString("base64url")),
    )!;
    writeFileSync(join(root, version), "wrong");
    await expect(host.other.getBytes(file!.id)).rejects.toThrow("integrity");
    await expect(host.other.put(data("first"))).rejects.toThrow("integrity");
    expect(await host.other.list()).toEqual([file!]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the Planner worker creates, reads and edits a selected file without changing another ticket or the body", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-editor-"));
  try {
    await createCommandProject(root, 3);
    let id: string;
    {
      await using app = await openDispatch(root);
      await app.start();
      const created = await app.createFile("row-1", "notes.md");
      id = created.id;
      const draft = await app.content("row-1", id);
      expect(draft).toMatchObject({ content: "", fileName: "notes.md" });
      using sql = new Database(join(root, "records.sqlite"), { readwrite: true });
      const records = app.storage.records;
      const snapshot = () => records.read(records.id("ticket:row-1"));
      const prior = await snapshot();
      const before = sql.query("SELECT revision FROM owner").get();
      sql.run(`CREATE TRIGGER reject_file BEFORE UPDATE ON records WHEN NEW.id LIKE '["blob-file",%'
               BEGIN SELECT RAISE(ABORT,'simulated disk failure'); END`);
      await expect(app.saveFile("row-1", id, "# Interrupted", draft.version)).rejects.toThrow("simulated disk failure");
      sql.run("DROP TRIGGER reject_file");
      expect(await snapshot()).toEqual(prior);
      expect(sql.query("SELECT revision FROM owner").get()).toEqual(before);
      expect(await app.content("row-1", id)).toMatchObject({ content: "" });
      await app.saveFile("row-1", id, "# Saved ✓", draft.version);
      await expect(app.saveFile("row-1", id, "# Stale", draft.version)).rejects.toThrow("Document changed");
      expect((await snapshot()).revision).not.toEqual(prior.revision);
      expect(sql.query("SELECT revision-1 AS revision FROM owner").get()).toEqual(before);
      expect(await app.content("row-1", id)).toMatchObject({ content: "# Saved ✓" });
      expect(await app.content("row-1")).toMatchObject({ content: "" });
      await expect(app.content("row-2", id)).rejects.toThrow();
      await app.move("row-1", "Done");
    }
    await using app = await openDispatch(root);
    await app.start();
    expect(await app.content("row-1", id)).toMatchObject({ content: "# Saved ✓", fileName: "notes.md" });
    expect((await app.page("done")).rows[0]?.resource?.shorthand).toBe("P-7001");
  } finally {
    await Promise.all([closeBackendWorkers(), stopExtensionPreparation()]);
    rmSync(root, { recursive: true, force: true });
  }
}, 30000);

for (const condition of ["retired", "frozen", "stale"]) {
  test(`a ${condition} worker cannot commit a staged file`, async () => {
    const root = mkdtempSync(join(tmpdir(), "ps-cancel-"));
    try {
      await createProject(root, 1, "local");
      using host = openProject(root, "local");
      const { storage } = host.connect("p", "pstdio.planner");
      const active = new AbortController();
      const old = await storage.records.read(storage.records.id("ticket:row-0"));
      if (condition === "stale") {
        const move = async (status: string) => {
          const row = await storage.records.read(old.recordId);
          await storage.records.commitIfCurrent({
            operationId: status,
            edits: [{ recordId: old.recordId, expectedRevision: row.revision, set: { "/statusId": status } }],
          });
        };
        await move("done");
        await move("ready");
      }
      const editor = host.editFile("row-0", new AbortController().signal);
      const ref = {
        project_id: "p",
        extension_instance_id: "pstdio.planner",
        scope_type: "resource",
        scope_id: "row-0",
      };
      const staged = await editor.extensionFileService.upload({
        ...ref,
        file_name: "notes.md",
        data: Buffer.from("pending"),
        signal: active.signal,
      });
      const store = await editor.extensionStorageService.open({
        owner: { workbenchId: "p", extensionId: "pstdio.planner" },
      });
      if (!("scopedRecords" in store)) throw Error("Missing records");
      const record = await storage.records.read(storage.records.id("ticket:row-0"));
      const updatedAt = new Date().toISOString();
      const files = [{ id: "doc", blobId: staged!.id, name: "notes.md", createdAt: updatedAt, updatedAt }];
      const replace = { ...(record.value as object), updatedAt, files };
      if (condition === "retired") active.abort(Error("retired"));
      if (condition === "frozen") host.work.freeze("p");
      if (condition === "stale") {
        expect(record.value).toEqual(old.value);
        expect(record.revision).not.toEqual(old.revision);
      }
      const save = store.scopedRecords("project", "p").commitIfCurrent({
        operationId: condition,
        edits: [{ recordId: record.recordId, expectedRevision: old.revision, replace }],
      });
      if (condition === "stale") expect(await save).toBeNull();
      else await expect(save).rejects.toThrow(condition === "frozen" ? "removing" : "retired");
      expect(await storage.records.read(record.recordId)).toEqual(record);
      expect(await storage.files.get(staged!.id)).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
}
test("an already cancelled SDK delete preserves content", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-delete-"));
  try {
    await createProject(root, 1, "local");
    using host = openProject(root, "local");
    const { storage } = host.connect("p", "pstdio.planner");
    const saved = await storage.files.put(data("kept"));
    const cancelled = createExtensionBlobsApi(host.dependencies, {
      projectId: "p",
      extensionId: "pstdio.planner",
      extensionInstanceId: "pstdio.planner",
      scopeType: "project",
      scopeId: "p",
      signal: AbortSignal.abort(Error("retired")),
    });
    await expect(cancelled.delete(saved.id)).rejects.toThrow("retired");
    expect(await storage.files.get(saved.id)).toEqual(saved);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
test("an upload that cannot create its transfer releases its source", async () => {
  const root = mkdtempSync(join(tmpdir(), "ps-upload-"));
  try {
    await createProject(root, 1, "local");
    using host = openProject(root, "local");
    writeFileSync(join(root, "storage"), "unavailable");
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        controller.enqueue(data("pending").data);
      },
      cancel() {
        cancelled = true;
      },
    });
    await expect(
      host.dependencies.extensionFileService.upload({
        project_id: "p",
        extension_instance_id: "pstdio.planner",
        scope_type: "project",
        scope_id: "p",
        file_name: "pending",
        data: stream,
      }),
    ).rejects.toThrow();
    expect(cancelled).toBe(true);
    expect(stream.locked).toBe(false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
