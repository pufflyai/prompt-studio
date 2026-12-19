import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createSyncSpace } from "pstdio-sync/encryption";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { historyItemId } from "../core-records/history/identity";

const owner = { projectId: "p", ownerId: "core", space: { type: "local-unclaimed" as const } };

test("unclaimed history uses its own local file and survives manager reopen without project notifications", async () => {
  const f = createSqliteRecordsFixture();
  try {
    const changes: unknown[] = [];
    const stop = f.records.subscribeProjectChanges((change) => changes.push(change));
    const id = historyItemId("session", "device-a", "s");
    const links = { "context:workspace:old": { role: "context" } };
    await f.records.forOwner(owner).commit({
      operationId: "local-links",
      edits: [{ id, kind: "history-session", set: { "/links": links } }],
    });
    expect(changes).toEqual([]);
    stop();
    expect(existsSync(join(f.home, "records", "p", "local-unclaimed.db"))).toBe(true);
    expect(existsSync(join(f.home, "records", "p", "project.db"))).toBe(false);
    await f.restart();
    expect((await f.records.forOwner(owner).get(id))?.value.links).toEqual(links);
    expect(await f.records.forOwner({ projectId: "p", ownerId: "core" }).get(id)).toBeUndefined();
    await f.records.projectDeleted("p");
    expect(existsSync(join(f.home, "records", "p"))).toBe(false);
  } finally {
    await f.close();
  }
});

test("unclaimed history stays internal and refuses asset/relay attachment before credentials are read", async () => {
  const f = createSqliteRecordsFixture();
  try {
    expect(() => f.records.forOwner({ ...owner, ownerId: "example.notes" })).toThrow("host-internal");
    await expect(f.records.registerKinds({ ...owner, ownerId: "example.notes", kinds: { note: {} } })).rejects.toThrow(
      "host-internal",
    );
    await expect(
      f.records.referencePage({
        owner: { ...owner, ownerId: "example.notes" },
        target: "core:source",
        dir: "in",
        limit: 1,
      }),
    ).rejects.toThrow("host-internal");
    expect(() => f.records.forAssets(owner)).toThrow("no asset API");
    expect(() => f.records.forAssetTransfers(owner)).toThrow("no asset API");
    let accessCalls = 0;
    const syncSpace = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
    });
    expect(() =>
      f.records.connectSpace({
        projectId: "p",
        space: owner.space,
        syncSpace,
        origin: "https://relay.example.invalid",
        access: async () => {
          accessCalls++;
          throw new Error("No relay belongs to local history");
        },
      }),
    ).toThrow("cannot sync");
    expect(accessCalls).toBe(0);
    expect(existsSync(join(f.home, "records"))).toBe(false);
  } finally {
    await f.close();
  }
});

test("the file deletion guard checks an unopened unclaimed history file", async () => {
  const f = createSqliteRecordsFixture();
  try {
    const bytes = Buffer.from("local source");
    const path = join(f.home, "source.txt");
    await Bun.write(path, bytes);
    f.local.files.insert({
      id: "source-file",
      project_id: "p",
      file_name: "source.txt",
      file_kind: "session",
      storage_path: path,
      size_bytes: bytes.length,
      hash: createHash("sha256").update(bytes).digest("hex"),
      mime_type: "text/plain",
    });
    const id = historyItemId("session", "device-a", "s");
    await f.records.forOwner(owner).commit({
      operationId: "file-context",
      edits: [
        {
          id,
          kind: "history-session",
          set: {
            "/links": {
              "context:file:source-file": { localTarget: { type: "file", id: "source-file" }, fromItem: true },
            },
          },
        },
      ],
    });
    await f.records.closeProject("p");
    expect(await f.core.links.hasFileReferences("p", "source-file")).toBe(true);
    await f.records
      .forOwner(owner)
      .commit({ operationId: "remove-file-context", edits: [{ id, kind: "history-session", delete: true }] });
    await f.records.closeProject("p");
    expect(await f.core.links.hasFileReferences("p", "source-file")).toBe(false);
  } finally {
    await f.close();
  }
});
