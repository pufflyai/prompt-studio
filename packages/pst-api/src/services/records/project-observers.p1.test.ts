import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "./service";
import type { ProjectRecordsChange, RecordsOwner, SpaceRecordsChange } from "./types";

test("host consumers observe exact project and private spaces without publishing private changes to project observers", async () => {
  const home = mkdtempSync(join(tmpdir(), "record-space-observers-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  local.projects.create({ id: "q", name: "Other project" });
  const { records } = createAppRecordsServices({
    home,
    storageRoot: join(home, "storage"),
    local,
    deviceId: "device",
  });
  const owner: RecordsOwner = {
    projectId: "p",
    ownerId: "example.a",
    space: { type: "private", userId: JSON.stringify(["https://manager.example", "alice"]) },
  };
  const shared: RecordsOwner = { projectId: "p", ownerId: owner.ownerId };
  const host: SpaceRecordsChange[] = [];
  const project: ProjectRecordsChange[] = [];
  let stopHost = () => {};
  let stopProject = () => {};
  try {
    stopHost = records.subscribeSpaceChanges("p", (event) => host.push(event));
    stopProject = records.subscribeProjectChanges((event) => project.push(event));
    await records.registerKinds({ ...owner, kinds: { item: {} } });
    await records.registerKinds({ ...shared, kinds: { item: {} } });
    await records.forOwner(owner).commit({
      operationId: "private",
      edits: [{ id: "one", kind: "item", replace: { title: "private content" } }],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(host).toEqual([{ projectId: "p", space: owner.space!, kinds: ["example.a/item"], origin: "local" }]);
    expect(project).toEqual([]);
    expect(JSON.stringify(host)).not.toContain("private content");
    await records.forOwner(shared).commit({
      operationId: "shared",
      edits: [{ id: "one", kind: "item", replace: { title: "shared" } }],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(host.at(-1)).toEqual({
      projectId: "p",
      space: { type: "project" },
      kinds: ["example.a/item"],
      origin: "local",
    });
    expect(project).toEqual([{ projectId: "p", kinds: ["example.a/item"], origin: "local" }]);
    const other = { ...owner, projectId: "q" };
    await records.registerKinds({ ...other, kinds: { item: {} } });
    await records.forOwner(other).commit({
      operationId: "other",
      edits: [{ id: "one", kind: "item", replace: { title: "other project" } }],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(host).toHaveLength(2);
    expect(project).toHaveLength(1);
    stopHost();
    await records.forOwner(owner).commit({
      operationId: "later",
      edits: [{ id: "one", kind: "item", set: { "/title": "later" } }],
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(host).toHaveLength(2);
    expect(project).toHaveLength(1);
  } finally {
    stopHost();
    stopProject();
    await records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
