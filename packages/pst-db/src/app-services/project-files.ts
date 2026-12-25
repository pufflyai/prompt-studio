import { and, asc, eq, gte, lt } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { meta, projects } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { createSqliteMetaService } from "../sqlite-services/local-state";
import { createSqliteProjectsService } from "../sqlite-services/projects";
import { withSqliteAppOperation } from "./operation-owner";

export interface ProjectFiles {
  checkNew(id: string): void;
  projectCreated(id: string): Promise<void>;
  projectDeleted(id: string): Promise<void>;
}

// Only an interrupted app operation authorizes repair. Missing files on an
// established project and deleted rows in imported homes are not such operations.
const prefix = "project-files:";
export const createProjectFileOperations = <T>(
  db: SqliteDbClient,
  files: ProjectFiles,
  dropRow: (db: CoreClient, id: string) => T,
) => {
  const local = createSqliteProjectsService(db);
  const receipts = createSqliteMetaService(db);
  const finish = async (id: string) => {
    const key = prefix + id;
    const receipt = db.select({ value: meta.value }).from(meta).where(eq(meta.key, key)).get();
    if (!receipt) return null;
    const action = receipt.value;
    const row = db.select({ deleted: projects.deleted_at }).from(projects).where(eq(projects.id, id)).get();
    if (!row || (action !== "create" && action !== "delete") || (action === "delete") !== (row.deleted !== null))
      throw new Error("Project file operation disagrees with registry");
    if (action === "create") await files.projectCreated(id);
    else await files.projectDeleted(id);
    // Drop the deletion receipt with the last registry row, never before the files.
    return db.transaction(
      (tx) => {
        const journal = createSqliteMetaService(tx);
        if (journal.get(key) !== action) throw new Error("Project file operation changed");
        journal.remove(key);
        return action === "delete" ? dropRow(tx, id) : null;
      },
      { behavior: "immediate" },
    );
  };
  return {
    create(input: Parameters<typeof local.create>[0]) {
      const id = input.id ?? crypto.randomUUID();
      return withSqliteAppOperation(db, prefix + id, async () => {
        files.checkNew(id);
        const project = db.transaction(
          (tx) => {
            const created = createSqliteProjectsService(tx).create({ ...input, id });
            createSqliteMetaService(tx).set(prefix + id, "create");
            return created;
          },
          { behavior: "immediate" },
        );
        await finish(id);
        return project;
      });
    },
    hardDelete: (id: string) =>
      withSqliteAppOperation(db, prefix + id, async () => {
        const key = prefix + id;
        if (receipts.get(key) !== "delete") {
          if (!local.get(id)) return null;
          db.transaction(
            (tx) => {
              if (!createSqliteProjectsService(tx).remove(id)) throw new Error("Project changed during removal");
              createSqliteMetaService(tx).set(key, "delete");
            },
            { behavior: "immediate" },
          );
        }
        return finish(id);
      }),
    async recover() {
      while (true) {
        const batch = db
          .select({ key: meta.key })
          .from(meta)
          .where(and(gte(meta.key, prefix), lt(meta.key, "project-files;")))
          .orderBy(asc(meta.key))
          .limit(64)
          .all();
        if (!batch.length) return;
        for (const { key } of batch) await withSqliteAppOperation(db, key, () => finish(key.slice(prefix.length)));
      }
    },
  };
};
