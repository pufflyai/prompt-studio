import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { createSqliteDb as createDb } from "../../db/sqlite/open";
import { files, projects } from "../../db/sqlite/tables";
import { createSkillsDBService } from "./skills";

const nowTimestamp = () => new Date().toISOString();

let close: (() => Promise<void>) | undefined;
let svc: ReturnType<typeof createSkillsDBService>;
let db: Awaited<ReturnType<typeof createDb>>["db"];
let projectId: string;
let entrypointFileId: string;
let extraFileId: string;

const insertFile = async (projectId: string, fileName: string) => {
  const id = crypto.randomUUID();
  const timestamp = nowTimestamp();
  await db.insert(files).values({
    id,
    project_id: projectId,
    file_name: fileName,
    file_kind: "skill",
    storage_path: `/tmp/${id}`,
    size_bytes: 0,
    created_at: timestamp,
    updated_at: timestamp,
  });
  return id;
};

beforeEach(async () => {
  const result = createDb({ path: ":memory:" });
  close = result.close;
  db = result.db;
  svc = createSkillsDBService(result.db);

  projectId = crypto.randomUUID();
  const timestamp = nowTimestamp();
  await result.db
    .insert(projects)
    .values({ id: projectId, name: "Test", shorthand: "T", created_at: timestamp, updated_at: timestamp });

  entrypointFileId = await insertFile(projectId, "SKILL.md");
  extraFileId = await insertFile(projectId, "example.md");
});

afterEach(async () => {
  try {
    await close?.();
  } finally {
    // Hooks recreate these owners; release closed engines between cases and files.
    close = undefined!;
    svc = undefined!;
    db = undefined!;
  }
});

describe("skillsService", () => {
  test("create and list skill files", async () => {
    const created = await svc.create({
      project_id: projectId,
      name: "create-pstdio-extension",
      description: "Hook helpers",
      files: [
        { path: "SKILL.md", file_id: entrypointFileId },
        { path: "references/example.md", file_id: extraFileId },
      ],
    });

    expect(created.files).toHaveLength(2);
    expect(created.files[0]?.path).toBe("SKILL.md");

    const listed = await svc.list(projectId);
    expect(listed).toHaveLength(1);
    expect(listed[0]?.files.some((file) => file.path === "references/example.md")).toBe(true);
  });

  test("update replaces files and description", async () => {
    await svc.create({
      project_id: projectId,
      name: "create-pstdio-extension",
      description: "Hook helpers",
      files: [{ path: "SKILL.md", file_id: entrypointFileId }],
    });

    const replacement = await insertFile(projectId, "SKILL.v2.md");

    const updated = await svc.update(projectId, "create-pstdio-extension", {
      description: "Updated hook helpers",
      files: [{ path: "SKILL.md", file_id: replacement }],
    });

    expect(updated).not.toBeNull();
    expect(updated?.description).toBe("Updated hook helpers");
    expect(updated?.files).toEqual([{ path: "SKILL.md", file_id: replacement }]);
  });

  test("remove soft deletes the skill", async () => {
    await svc.create({
      project_id: projectId,
      name: "create-pstdio-extension",
      description: "Hook helpers",
      files: [{ path: "SKILL.md", file_id: entrypointFileId }],
    });

    const removed = await svc.remove(projectId, "create-pstdio-extension");
    expect(removed).toBe(true);

    const listed = await svc.list(projectId);
    expect(listed).toHaveLength(0);
  });
});

test("invalid replacement and removal preserve the current skill and its owned file", async () => {
  const created = await svc.create({
    project_id: projectId,
    name: "private",
    description: "Original",
    files: [{ path: "SKILL.md", file_id: entrypointFileId }],
  });
  const foreignId = crypto.randomUUID();
  const stamp = nowTimestamp();
  await db
    .insert(projects)
    .values({ id: foreignId, name: "Foreign", shorthand: "F", created_at: stamp, updated_at: stamp });
  const foreignFile = await insertFile(foreignId, "SKILL.md");
  await expect(
    svc.update(projectId, "private", { description: "Wrong", files: [{ path: "SKILL.md", file_id: foreignFile }] }),
  ).rejects.toThrow("project and owner");
  expect(await svc.getByName(projectId, "private")).toEqual(created);
  await expect(
    svc.update(projectId, "private", {
      files: [
        { path: "a", file_id: entrypointFileId },
        { path: "b", file_id: entrypointFileId },
      ],
    }),
  ).rejects.toThrow("unique");
  expect(await svc.getByName(projectId, "private")).toEqual(created);
  const { createFilesDBService } = await import("../files/files");
  let removedBytes = false;
  await expect(
    createFilesDBService(db).remove(entrypointFileId, () => {
      removedBytes = true;
    }),
  ).rejects.toThrow("belongs to a skill");
  expect(removedBytes).toBe(false);
  expect(await createFilesDBService(db).get(entrypointFileId)).not.toBeNull();
});
