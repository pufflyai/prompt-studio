import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createSqliteCoreServices, openSqliteDatabase } from "pstdio-db/sqlite";
import { createAppRecordsServices } from "./service";
import type { ProjectRecordsChange } from "./types";

test("project registry survives reopen and shared notifications follow durable rows without private content", async () => {
  const home = mkdtempSync(join(tmpdir(), "record-project-events-"));
  const connection = openSqliteDatabase({ home: ":memory:", experimental: true });
  const local = createSqliteCoreServices(connection.db);
  local.projects.create({ id: "p", name: "Project" });
  const input = { home, storageRoot: join(home, "storage"), deviceId: "device-a", local };
  let services = createAppRecordsServices(input);
  const owner = { projectId: "p", ownerId: "example.a" };
  const privateOwner = {
    ...owner,
    space: { type: "private" as const, userId: JSON.stringify(["https://manager.example", "alice"]) },
  };
  const seen: ProjectRecordsChange[] = [];
  const notified = Promise.withResolvers<unknown>();
  const stop = services.records.subscribeProjectChanges((event) => {
    seen.push(event);
    const reader = new Database(join(home, "records", "p", "project.db"), { readonly: true });
    try {
      notified.resolve(
        JSON.parse(
          reader.query<{ val: string }, [string]>("SELECT val FROM items WHERE id = ?").get("example.a:one")!.val,
        ),
      );
    } finally {
      reader.close();
    }
  });
  try {
    await services.records.registerKinds({
      ...owner,
      kinds: { note: { indexes: [{ equality: ["status"], orderBy: ["rank"] }] } },
    });
    await services.records.registerKinds({ ...privateOwner, kinds: { secret: {} } });
    await services.records.forOwner(privateOwner).commit({
      operationId: "private",
      edits: [{ id: "private", kind: "secret", replace: { secret: "never notified" } }],
    });
    expect(seen).toEqual([]);
    expect((await services.records.projectKinds("p")).filter((entry) => entry.ownerId === owner.ownerId)).toEqual([
      { ownerId: owner.ownerId, kind: "note", indexes: [["id"], ["status", "rank"]] },
    ]);
    await services.records
      .forOwner(owner)
      .commit({ operationId: "shared", edits: [{ id: "one", kind: "note", replace: { status: "open", rank: 1 } }] });
    expect(await notified.promise).toEqual({ status: "open", rank: 1 });
    expect(seen).toEqual([{ projectId: "p", kinds: ["example.a/note"], origin: "local" }]);
    stop();
    await services.records
      .forOwner(owner)
      .commit({ operationId: "later", edits: [{ id: "one", kind: "note", set: { "/rank": 2 } }] });
    expect(seen).toHaveLength(1);
    await services.records.close();
    services = createAppRecordsServices(input);
    expect((await services.records.projectKinds("p")).filter((entry) => entry.ownerId === owner.ownerId)).toEqual([
      { ownerId: owner.ownerId, kind: "note", indexes: [["id"], ["status", "rank"]] },
    ]);
  } finally {
    stop();
    await services.records.close();
    connection.close();
    rmSync(home, { recursive: true, force: true });
  }
});
