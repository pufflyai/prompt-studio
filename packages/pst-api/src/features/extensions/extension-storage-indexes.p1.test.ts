import { expect, test } from "bun:test";
import { sql } from "drizzle-orm";
import { legacyExtensionApi } from "pstdio-api-contracts/extension-host";
import { createDb, createExtensionStorageDBService, createProjectsDBService } from "pstdio-db";
import { normalizeExtensionSources } from "pstdio-extensions";
import { expectRejection } from "../../test-utils/expect-rejection";
import { installExtensionStorageIndexes } from "./extension-storage-indexes";

const runtimeFor = (names: [string, string]) =>
  normalizeExtensionSources(
    names.map((name, i) => ({
      sourcePath: `/fixture/${i}/extension.ts`,
      sourceKind: "local_path" as const,
      packagePath: `/fixture/${i}`,
      manifest: {
        id: `example.index-${i}`,
        name: `index-${i}`,
        displayName: `Index ${i}`,
        version: "1.0.0",
        publisher: "example",
        main: "./extension.ts",
        enginesPstdio: `^${legacyExtensionApi.apiVersion}`,
      },
      definition: { storageIndexes: [{ name, fields: { title: { path: ["title"], type: "string" as const } } }] },
    })),
  );

test("collection indexes are scoped and ready before the first extension query", async () => {
  const connection = await createDb({ path: ":memory:" });
  try {
    const project = await createProjectsDBService(connection.db).create({ name: "Scoped collection indexes" });
    const service = createExtensionStorageDBService(connection.db);
    const runtime = runtimeFor(["requests", "unused"]);
    runtime.extensions[0].definition.storageIndexes = [
      {
        name: "requests",
        collection: "requests",
        fields: { ticketId: { path: ["ticketId"], type: "string" } },
        equality: ["ticketId"],
      },
    ];
    const schemaObjects = async () =>
      (
        await connection.db.execute(sql`
      SELECT 'relation' AS kind,relname AS name FROM pg_class WHERE relnamespace='public'::regnamespace
      UNION ALL SELECT 'statistics',stxname FROM pg_statistic_ext WHERE stxnamespace='public'::regnamespace
      UNION ALL SELECT 'trigger',tgname FROM pg_trigger WHERE NOT tgisinternal
      ORDER BY 1,2`)
      ).rows;
    const before = await schemaObjects();
    await installExtensionStorageIndexes(service, project.id, runtime);
    expect(await schemaObjects()).toEqual(before);
    const storage = await service.open({ owner: { workbenchId: project.id, extensionId: "example.index-0" } });
    const addresses = [
      ["project", project.id, "collection", "requests", "one"],
      ["project", project.id, "collection", "attempts", "two"],
      ["resource", "another", "collection", "requests", "three"],
    ].map((parts) => JSON.stringify(parts));
    await storage.records.commit({
      operationId: "seed",
      edits: addresses.map((recordId) => ({ recordId, replace: { value: { ticketId: "selected" }, sortOrder: null } })),
    });
    const page = await storage.records.query({
      index: "requests",
      where: { field: "ticketId", op: "eq", value: "selected" },
    });
    expect(page.records.map(({ recordId }) => recordId)).toEqual([addresses[0]]);
    expect(page.records[0].fields).toEqual({ ticketId: "selected" });
    const scoped = storage.scopedRecords("project", project.id);
    await scoped.defineIndexes([
      {
        name: "byTicket",
        fields: { ticketId: { type: "string", path: ["value", "ticketId"], derive: { kind: "string" } } },
        equality: ["ticketId"],
        countBy: ["ticketId"],
        alternateOrders: [[{ field: "ticketId", direction: "asc" }]],
      },
    ]);
    expect((await scoped.aggregate({ index: "byTicket", groupBy: "ticketId" })).count).toBe(3);
    expect(await schemaObjects()).toEqual(before);
  } finally {
    await connection.close();
  }
});

test("failed multi-extension index installation preserves every previous runtime query", async () => {
  const connection = await createDb({ path: ":memory:" });
  try {
    const { db } = connection;
    const project = await createProjectsDBService(db).create({ name: "Atomic index installation" });
    const service = createExtensionStorageDBService(db);
    await installExtensionStorageIndexes(service, project.id, runtimeFor(["old-a", "old-b"]));
    const storage = await service.open({ owner: { workbenchId: project.id, extensionId: "example.index-0" } });
    await storage.records.commit({ operationId: "seed", edits: [{ recordId: "one", replace: { title: "Saved" } }] });
    await db.execute(sql`ALTER TABLE owners ADD CONSTRAINT reject_new_b CHECK (NOT (record_indexes ? 'new-b'))`);
    await expectRejection(
      installExtensionStorageIndexes(service, project.id, runtimeFor(["new-a", "new-b"])),
    ).toThrow();
    expect((await storage.records.query({ index: "old-a" })).records.map((record) => record.recordId)).toEqual(["one"]);
    const other = await service.open({ owner: { workbenchId: project.id, extensionId: "example.index-1" } });
    expect((await other.records.query({ index: "old-b" })).records).toEqual([]);
    await expectRejection(storage.records.query({ index: "new-a" })).toThrow("not installed");
    await db.execute(sql`ALTER TABLE owners DROP CONSTRAINT reject_new_b`);
    await expectRejection(
      installExtensionStorageIndexes(service, project.id, runtimeFor(["new-a", "new-b"]), () => {
        throw new Error("Candidate generation was superseded");
      }),
    ).toThrow("superseded");
    expect((await storage.records.query({ index: "old-a" })).records.map((record) => record.recordId)).toEqual(["one"]);
    expect((await other.records.query({ index: "old-b" })).records).toEqual([]);
    await installExtensionStorageIndexes(service, project.id, runtimeFor(["new-a", "new-b"]));
    expect((await storage.records.query({ index: "new-a" })).records.map((record) => record.recordId)).toEqual(["one"]);
    await expectRejection(storage.records.query({ index: "old-a" })).toThrow("not installed");
  } finally {
    await connection.close();
  }
});

test("a candidate superseded during index commit restores the last published indexes", async () => {
  const { mkdtemp, writeFile, rm } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { createProjectExtensionRuntimeCatalog } = await import("./project-extension-runtime-catalog");
  const root = await mkdtemp(join(tmpdir(), "index-catalog-"));
  const connection = await createDb({ path: ":memory:" });
  try {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        name: "index-0",
        publisher: "example",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: `^${legacyExtensionApi.apiVersion}` },
      }),
    );
    await writeFile(join(root, "extension.ts"), "export default {};");
    const project = await createProjectsDBService(connection.db).create({ name: "Accepted catalog candidate" });
    const service = createExtensionStorageDBService(connection.db);
    let index = "old";
    let invalidateAccepted = false;
    let failNext = false;
    const published: number[] = [];
    const catalog = createProjectExtensionRuntimeCatalog({
      projectService: {
        get: async () => {
          if (failNext) throw new Error("Next load failed");
          return project;
        },
      } as never,
      workspaceService: { getDefault: async () => null } as never,
      extensionService: {
        listEnabledSourcesForProject: async () => [
          {
            instance: { id: "instance", namespace: "index-0", enabled: true },
            installedSource: {
              id: "source",
              extension_id: "example.index-0",
              source_kind: "local_path",
              source_path: root,
              status: "loaded",
            },
          },
        ],
      } as never,
      loadSources: async () => ({
        sources: [
          {
            sourcePath: join(root, "extension.ts"),
            sourceKind: "local_path",
            packagePath: root,
            manifest: {
              id: "example.index-0",
              name: "index-0",
              displayName: "Index",
              version: "1.0.0",
              publisher: "example",
              main: "./extension.ts",
              enginesPstdio: `^${legacyExtensionApi.apiVersion}`,
            },
            definition: { storageIndexes: [{ name: index, fields: { title: { path: ["title"], type: "string" } } }] },
          },
        ],
        diagnostics: [],
      }),
      extensionStorageService: {
        installIndexes: async (owners, validate) => {
          await service.installIndexes(owners, validate);
          if (invalidateAccepted) {
            invalidateAccepted = false;
            failNext = true;
            catalog.invalidate({ projectId: project.id, reason: "source_changed" });
          }
        },
      },
      observer: { onPublish: ({ generation }) => published.push(generation) },
    });
    const original = await catalog.get(project.id);
    expect(original.runtime.extensions[0].definition.storageIndexes?.[0].name).toBe("old");
    index = "new";
    await writeFile(join(root, "extension.ts"), "export default { changed: true };");
    catalog.invalidate({ projectId: project.id, sourcePath: root, reason: "source_changed" });
    invalidateAccepted = true;
    const fallback = await catalog.get(project.id);
    expect(fallback.stale?.message).toBe("Next load failed");
    expect(fallback.runtime.extensions[0].definition.storageIndexes?.[0].name).toBe("old");
    expect(fallback.generation).toBe(original.generation);
    expect(published).toEqual([original.generation]);
    const storage = await service.open({ owner: { workbenchId: project.id, extensionId: "example.index-0" } });
    expect((await storage.records.query({ index: "old" })).records).toEqual([]);
    await expect(storage.records.query({ index: "new" })).rejects.toThrow();
  } finally {
    await connection.close();
    await rm(root, { recursive: true, force: true });
  }
});
