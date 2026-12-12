import { eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { databaseAuthorityFor } from "../db/database-authority";
import { files, sessions, workspaces } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { withHistoryJournal } from "../sqlite-services/history-journal";
import { withSqliteFile } from "./file-operations";
import { fileColumns } from "./local-columns";
import type { LocalResourceLinks } from "./local-resource-links";

type FileRow = typeof files.$inferSelect;
const hasReferences = (db: CoreClient, id: string) =>
  !!db.select({ id: sessions.id }).from(sessions).where(eq(sessions.session_file_id, id)).limit(1).get() ||
  !!db.select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.startup_log_file_id, id)).limit(1).get();
const sameFile = (before: FileRow, current: FileRow) =>
  ["storage_path", "updated_at", "size_bytes", "hash", "owner", "scope", "path"].every(
    (key) => before[key as keyof FileRow] === current[key as keyof FileRow],
  );
const changedFile = () => new Error("File changed while its bytes were being updated; retry.");

export const createSqliteFilesAppService = (
  db: SqliteDbClient,
  links: Pick<LocalResourceLinks, "runWithFileReferences">,
) => {
  const read = (id: string) => db.select().from(files).where(eq(files.id, id)).get() ?? null;
  const writes = withHistoryJournal(db, "file", {
    updateMetadata(id: string, input: { size_bytes: number; hash: string; updated_at: string }, expected: FileRow) {
      const current = read(id);
      if (!current || !sameFile(expected, current)) throw changedFile();
      db.update(files).set(input).where(eq(files.id, id)).run();
      return true;
    },
    remove(id: string, expected: FileRow) {
      const current = read(id);
      if (!current || !sameFile(expected, current)) throw changedFile();
      if (hasReferences(db, id)) throw new Error("File is in use by a session or workspace.");
      db.delete(files).where(eq(files.id, id)).run();
      return true;
    },
  });
  return {
    authority: databaseAuthorityFor(db),
    withRemoval: <T>(id: string, run: () => Promise<T>) => withSqliteFile(db, id, run),
    get: async (id: string) => db.select(fileColumns).from(files).where(eq(files.id, id)).get() ?? null,
    list: async (projectId: string) =>
      db.select(fileColumns).from(files).where(eq(files.project_id, projectId)).orderBy(files.created_at).all(),
    insert: async (input: typeof files.$inferInsert) => {
      db.insert(files)
        .values({ owner: "pstdio", ...input })
        .run();
    },
    updateMetadata: (
      id: string,
      input: { size_bytes: number; hash: string; updated_at: string },
      beforeWrite?: (file: FileRow) => void | Promise<void>,
    ) =>
      withSqliteFile(db, id, async () => {
        const current = read(id);
        if (!current) return false;
        await beforeWrite?.(current);
        return writes.updateMetadata(id, input, current);
      }),
    remove: (
      id: string,
      beforeDelete?: (file: FileRow, options?: { retainSourceUntilCommit?: boolean }) => void | Promise<void>,
    ) =>
      withSqliteFile(db, id, async () => {
        const current = read(id);
        if (!current) return false;
        if (current.owner?.startsWith("skill:")) throw new Error("File belongs to a skill.");
        if (hasReferences(db, id)) throw new Error("File is in use by a session or workspace.");
        await beforeDelete?.(current, { retainSourceUntilCommit: true });
        return links.runWithFileReferences(current.project_id, current.id, (used) => {
          if (used) throw new Error("File is in use by a record.");
          return writes.remove(id, current);
        });
      }),
  };
};
