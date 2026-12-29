import { and, eq, isNull, sql } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { project_extensions, projects } from "../../../db/schemas.pg";
import { deriveShorthand } from "../../../services/projects/derive-shorthand";
import { projectExtensionRow } from "../extension-instances/project-extension-row";
import { pruneAllDocumentFiles } from "../extension-storage/document-file-retention";
import { dropRecordIndexes } from "../extension-storage/record-index-lifecycle";
import { recordIndexRows as storage_record_indexes } from "../extension-storage/record-index-rows";
import { pruneRecoveryProject } from "../extension-storage/recovery-file-retention";

type ProjectRecord = typeof projects.$inferSelect;

const nowTimestamp = () => new Date().toISOString();

export const createProjectsDBService = (db: DbClient) => {
  const list = async () => db.select().from(projects).where(isNull(projects.deleted_at)).orderBy(projects.created_at);

  const get = async (id: string) => {
    const [project] = await db
      .select()
      .from(projects)
      .where(and(eq(projects.id, id), isNull(projects.deleted_at)));
    return project ?? null;
  };

  const create = async (input: { id?: string; name: string }) => {
    const timestamp = nowTimestamp();
    const project: ProjectRecord = {
      id: input.id ?? crypto.randomUUID(),
      name: input.name,
      shorthand: deriveShorthand(input.name),
      default_agent_id: null,
      default_agent_model: null,
      startup_script: null,
      created_at: timestamp,
      updated_at: timestamp,
      deleted_at: null,
    };

    await db.insert(projects).values(project);

    return project;
  };

  const update = async (id: string, input: { name: string }) => {
    const existing = await get(id);

    if (!existing) return null;

    const updated: ProjectRecord = {
      ...existing,
      name: input.name,
      updated_at: nowTimestamp(),
    };

    await db.update(projects).set({ name: updated.name, updated_at: updated.updated_at }).where(eq(projects.id, id));

    return updated;
  };

  const remove = async (id: string) => {
    const existing = await get(id);

    if (!existing) return false;

    await db.update(projects).set({ deleted_at: nowTimestamp() }).where(eq(projects.id, id));

    return true;
  };

  // Capture rows for committed sync deletions before the project FK cascades them.
  const hardDelete = async (id: string) => {
    const result = await db.transaction(async (tx) => {
      await dropRecordIndexes(
        tx,
        sql`${storage_record_indexes.owner_id} IN (SELECT id FROM owners WHERE project_id=${id})`,
      );
      const extensionInstances = await tx
        .select()
        .from(project_extensions)
        .where(eq(project_extensions.project_id, id));
      const [deleted] = await tx.delete(projects).where(eq(projects.id, id)).returning({ id: projects.id });
      if (!deleted) return null;
      return { extensionInstances: extensionInstances.map(projectExtensionRow) };
    });
    if (result) await pruneRecoveryProject(db, id);
    if (result) await pruneAllDocumentFiles(db, id);
    return result;
  };

  return {
    list,
    get,
    create,
    update,
    remove,
    hardDelete,
  };
};
