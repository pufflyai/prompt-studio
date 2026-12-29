import { afterEach, beforeEach, expect, test } from "bun:test";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import { createProjectsDBService } from "../projects/projects";
import { createFilesDBService } from "./files";

let close: () => Promise<void>;
let db: Awaited<ReturnType<typeof createDb>>["db"];
let service: ReturnType<typeof createFilesDBService>;
let projectId: string;

const setup = async () => {
  const result = createDb({ path: ":memory:" });
  close = result.close;
  db = result.db;
  service = createFilesDBService(db);

  const projectsService = createProjectsDBService(db);
  const project = await projectsService.create({ name: "test-project" });
  projectId = project.id;

  return result;
};

const insertFile = async (fileName = "note.txt") => {
  const timestamp = new Date().toISOString();
  const file = {
    id: crypto.randomUUID(),
    project_id: projectId,
    file_name: fileName,
    file_kind: "attachment",
    storage_path: `/tmp/${fileName}`,
    mime_type: "text/plain",
    size_bytes: 11,
    hash: "abc123",
    created_at: timestamp,
    updated_at: timestamp,
  };

  await service.insert(file);
  return file;
};

beforeEach(async () => {
  await setup();
});

afterEach(async () => {
  try {
    await close?.();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    db = undefined!;
    service = undefined!;
  }
});

test("insert and get returns the file record", async () => {
  const file = await insertFile();

  const fetched = await service.get(file.id);
  expect(fetched?.id).toBe(file.id);
  expect(fetched?.file_name).toBe("note.txt");
  expect(fetched?.size_bytes).toBe(11);
});

test("list returns files for a project", async () => {
  await insertFile();

  const files = await service.list(projectId);
  expect(files.length).toBeGreaterThanOrEqual(1);
  expect(files[0]?.project_id).toBe(projectId);
});

test("updateMetadata updates size, hash, and timestamp", async () => {
  await insertFile();

  const files = await service.list(projectId);
  const file = files[0]!;

  await service.updateMetadata(file.id, {
    size_bytes: 99,
    hash: "new-hash",
    updated_at: new Date().toISOString(),
  });

  const updated = await service.get(file.id);
  expect(updated?.size_bytes).toBe(99);
  expect(updated?.hash).toBe("new-hash");
});

test("remove deletes the file record", async () => {
  await insertFile();

  const files = await service.list(projectId);
  const file = files[0]!;

  await service.remove(file.id);

  const fetched = await service.get(file.id);
  expect(fetched).toBeNull();
});

test("a referenced file is refused before removing its bytes", async () => {
  const file = await insertFile();
  const { createSessionsDBService } = await import("../sessions/sessions");
  const session = await createSessionsDBService(db).create({
    project_id: projectId,
    title: "Referenced file",
    agent: "codex",
  });
  const { sessions } = await import("../../db/sqlite/tables");
  const { eq } = await import("drizzle-orm");
  await db.update(sessions).set({ session_file_id: file.id }).where(eq(sessions.id, session.id));
  let deletedBytes = false;
  await expect(
    service.remove(file.id, () => {
      deletedBytes = true;
    }),
  ).rejects.toThrow("in use");
  expect(deletedBytes).toBe(false);
  expect(await service.get(file.id)).toEqual(file);
});
