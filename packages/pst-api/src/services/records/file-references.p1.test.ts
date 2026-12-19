import { expect, spyOn, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import * as fsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "./service";

const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "record-file-guard-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const path = join(home, "checkpoint");
  writeFileSync(path, "checkpoint");
  local.files.insert({
    id: "file",
    project_id: "p",
    file_name: "checkpoint",
    file_kind: "session_messages",
    storage_path: path,
    size_bytes: 10,
  });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  let services = createAppRecordsServices(input);
  return {
    get services() {
      return services;
    },
    get local() {
      return local;
    },
    path,
    async restart() {
      await services.records.close();
      services = createAppRecordsServices(input);
    },
    async close() {
      await services.records.close();
      connection.close();
      rmSync(home, { recursive: true, force: true });
    },
  };
};
const owner = { projectId: "p", ownerId: "example.a" };
const link = { "source:file:file": { localTarget: { type: "file", id: "file" }, fromItem: true } };

test("a writer paused in actual asset verification cannot admit a file ref after synchronous metadata deletion", async () => {
  const f = fixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let writing: Promise<unknown> | undefined;
  let restore = () => {};
  try {
    await f.services.records.registerKinds({ ...owner, kinds: { note: { refs: "links" } } });
    const asset = await f.services.records
      .forAssets(owner)
      .stage({ operationId: "asset", source: new Blob(["actual immutable bytes"]) });
    const original = fsPromises.stat;
    let pause = true;
    const blocked = spyOn(fsPromises, "stat").mockImplementation((async (...args: Parameters<typeof original>) => {
      const result = await original(...args);
      if (pause && String(args[0]).includes("/versions/")) {
        pause = false;
        entered.resolve();
        await release.promise;
      }
      return result;
    }) as typeof original);
    restore = () => blocked.mockRestore();
    writing = f.services.records.forOwner(owner).commit({
      operationId: "write",
      edits: [{ id: "one", kind: "note", replace: { links: link, payload: { $asset: asset } } }],
    });
    void writing.catch(() => {});
    await Promise.race([
      entered.promise,
      writing.then(() => {
        throw new Error("Writer did not reach asset verification barrier");
      }),
    ]);
    expect(
      await f.services.core.links.runWithFileReferences("p", "file", (used) => {
        if (used) return false;
        f.local.files.remove("file");
        unlinkSync(f.path);
        return true;
      }),
    ).toBe(true);
    release.resolve();
    await expect(writing).rejects.toThrow("file_reference_unavailable");
    expect(await f.services.records.forOwner(owner).get("one")).toBeUndefined();
    expect(f.local.files.get("file")).toBeNull();
    expect(existsSync(f.path)).toBe(false);
  } finally {
    release.resolve();
    await writing?.catch(() => {});
    restore();
    await f.close();
  }
});

test("an admitted ref protects checkpoint metadata and bytes, including an unopened private space after restart", async () => {
  const f = fixture();
  try {
    const privateOwner = {
      ...owner,
      space: { type: "private" as const, userId: JSON.stringify(["https://manager.example", "alice"]) },
    };
    await f.services.records.registerKinds({ ...privateOwner, kinds: { note: { refs: "links" } } });
    await f.services.records
      .forOwner(privateOwner)
      .commit({ operationId: "write", edits: [{ id: "one", kind: "note", replace: { links: link } }] });
    await f.restart();
    expect(
      await f.services.core.links.runWithFileReferences("p", "file", (used) => {
        if (!used) {
          f.local.files.remove("file");
          unlinkSync(f.path);
        }
        return used;
      }),
    ).toBe(true);
    expect(f.local.files.get("file")).not.toBeNull();
    expect(existsSync(f.path)).toBe(true);
  } finally {
    await f.close();
  }
});
