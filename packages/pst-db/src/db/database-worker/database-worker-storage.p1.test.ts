import { expect, test } from "bun:test";
import { rejects } from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { coreOwnerId, resourceNumbersDocumentId } from "pst-sync/records";
import { seedDocumentHistory } from "../../legacy/services/extension-storage/document-history.fixture";
import { createArtifactFileProjectionsDBService } from "../../services/extension-storage/artifact-file-projections";
import { createExtensionStorageDBService } from "../../services/extension-storage/extension-storage";
import { populateExtensionStorageFixture } from "../../services/extension-storage/extension-storage.fixture";
import { createFilesDBService } from "../../services/files/files";
import { createProjectsDBService } from "../../services/projects/projects";
import { createDb as openLegacy } from "../connection.pglite";
import { createDb, openSqliteWorker } from "../sqlite/remote";

test("file-backed text and recovery points survive a SQLite worker restart", async () => {
  const root = await mkdtemp(join(tmpdir(), "database-worker-storage-"));
  const path = join(root, "database");
  const firstText = "Saved text 日本語 🦉";
  let database: Awaited<ReturnType<typeof createDb>> | undefined;
  try {
    database = await createDb({ path });
    const { projectAId, svc } = await populateExtensionStorageFixture(database);
    const owner = { workbenchId: projectAId, extensionId: "ext.example" };
    const file = { owner, fileId: "notes" };
    const authority = createFilesDBService(database.db).authority;
    expect(authority).toBe(`database:${database.path}`);
    const note = svc.openTextDocument(file);
    await note.save(firstText);
    await svc.recovery.capture(projectAId, new Date("2026-11-22T09:00:00Z"));
    const [point] = await svc.recovery.list(projectAId);
    expect(point).toMatchObject({ capturedAt: "2026-11-22T09:00:00.000Z", extensions: ["ext.example"] });
    await note.save("Edited text");
    await database.close();

    database = await createDb({ path });
    const reopened = createExtensionStorageDBService(database.db);
    expect(createFilesDBService(database.db).authority).toBe(authority);
    expect(await reopened.openTextDocument(file).read()).toBe("Edited text");
    await reopened.recovery.restore(projectAId, point!);
    expect(await reopened.openTextDocument(file).read()).toBe(firstText);
  } finally {
    await database?.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("a worker still refuses unresolved mirror roots from an existing migration archive", async () => {
  const root = await mkdtemp(join(tmpdir(), "database-worker-mirrors-"));
  const path = join(root, "database");
  let database: Awaited<ReturnType<typeof createDb>> | undefined;
  try {
    database = await createDb({ path });
    const project = await createProjectsDBService(database.db).create({ name: "Mirrors" });
    const owner = { workbenchId: project.id, extensionId: "example.files" };
    const original = createArtifactFileProjectionsDBService(database.db);
    expect(await original.open("known", owner).initialize({})).toBe(true);
    await database.close();

    const archiveRoot = `${path}-migration-exports`;
    const archive = join(archiveRoot, "artifact_file_projection_roots.jsonl");
    const archivedRoots = '{"projection_key":"known"}\n{"projection_key":"unresolved"}\n';
    await mkdir(archiveRoot, { recursive: true });
    await writeFile(archive, archivedRoots);
    database = await createDb({ path });
    const projections = createArtifactFileProjectionsDBService(database.db);
    const refused = await projections
      .open("unresolved", owner)
      .read()
      .catch((error: unknown) => error);
    expect(refused).toMatchObject({ message: expect.stringContaining("owner needs repair") });
    expect(await projections.open("known", owner).read()).toEqual({ initialized: true, state: {} });
    expect(await readFile(archive, "utf8")).toBe(archivedRoots);
  } finally {
    await database?.close();
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);

test("a failed SQLite upgrade preserves a damaged legacy owner and reports both recovery errors", async () => {
  const root = await mkdtemp(join(tmpdir(), "database-worker-legacy-"));
  const path = join(root, "database");
  const backups = join(root, "backups");
  try {
    const source = await openLegacy({ path });
    try {
      await source.pglite.exec(
        "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Broken numbers','P',now(),now())",
      );
      const { rows } = await source.pglite.query<{ id: number }>(
        "INSERT INTO owners(project_id,extension_id) VALUES('p',$1) RETURNING id",
        [coreOwnerId],
      );
      await seedDocumentHistory(source.db, {
        owner_id: rows[0]!.id,
        document_id: resourceNumbersDocumentId,
        state: new Uint8Array([255]),
      });
    } finally {
      await source.close();
    }

    await writeFile(backups, "Blocked recovery directory");
    const phases: string[] = [];
    await rejects(
      openSqliteWorker({
        path,
        onPhase: (phase) => phases.push(phase),
        onUnexpectedExit: (error) => {
          throw error;
        },
      }).then((connection) => connection.close()),
      (failure: unknown) => {
        expect(failure).toBeInstanceOf(AggregateError);
        expect((failure as AggregateError).message).toContain("Recovery export failed");
        expect((failure as AggregateError).errors).toEqual([
          expect.any(Error),
          expect.objectContaining({ code: expect.stringMatching(/^(ENOTDIR|EEXIST)$/) }),
        ]);
        return true;
      },
    );
    expect(phases).toContain("database_opened");
    expect((await stat(path)).isDirectory()).toBe(true);

    // Retry through the worker after fixing the export location. The unreadable
    // history must still be present, and even a successful export cannot clear it.
    await rm(backups);
    await rejects(
      createDb({ path }).then((connection) => connection.close()),
      (failure: unknown) => {
        expect(failure).toMatchObject({
          message: expect.stringContaining("Source retained."),
          cause: expect.any(Error),
        });
        return true;
      },
    );
    const [run] = await readdir(backups);
    const archive = JSON.parse(await readFile(join(backups, run!, "p", `${coreOwnerId}.json`), "utf8"));
    expect(archive.owner).toEqual({ workbenchId: "p", extensionId: coreOwnerId });
    expect(archive.document_files).toContainEqual(
      expect.objectContaining({
        key: resourceNumbersDocumentId,
        files: expect.arrayContaining([expect.objectContaining({ kind: "state", data: "\\xff" })]),
      }),
    );
    expect((await stat(path)).isDirectory()).toBe(true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}, 30_000);
