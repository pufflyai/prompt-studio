import { and, eq, isNull, or } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { files } from "../db/schemas.sqlite";
import { withHistoryJournal } from "../sqlite-services/history-journal";
import { createSqliteExtensionOwners } from "./extension-owner";
import { withSqliteFile } from "./file-operations";
import { fileColumns } from "./local-columns";

interface ExtensionFileScope {
  project_id: string;
  extension_instance_id: string;
  scope_type: string;
  scope_id: string | null;
}
type OwnedFile = Pick<ExtensionFileScope, "project_id" | "extension_instance_id"> & { file_id: string };
const encodeFileScope = (scope: Pick<ExtensionFileScope, "scope_type" | "scope_id">) =>
  JSON.stringify([scope.scope_type, scope.scope_id]);

export const createSqliteExtensionFilesAppService = (db: SqliteDbClient) => {
  const owners = createSqliteExtensionOwners(db);
  const ownerFor = (input: Pick<ExtensionFileScope, "project_id" | "extension_instance_id">) =>
    owners.resolveInstance(input.extension_instance_id, input.project_id)?.extensionId ?? null;
  const writes = withHistoryJournal(db, "file", {
    attach(fileId: string, input: ExtensionFileScope) {
      const owner = ownerFor(input);
      if (!owner) throw new Error("Extension file owner is not in this project.");
      const file = db
        .update(files)
        .set({ owner, scope: encodeFileScope(input), path: null })
        .where(
          and(
            eq(files.id, fileId),
            eq(files.project_id, input.project_id),
            or(isNull(files.owner), eq(files.owner, "pstdio")),
          ),
        )
        .returning(fileColumns)
        .get();
      if (!file) throw new Error("File already belongs to another owner or project.");
      return {
        id: file.id,
        project_id: input.project_id,
        extension_instance_id: input.extension_instance_id,
        file_id: file.id,
        scope_type: input.scope_type,
        scope_id: input.scope_id,
        created_at: file.created_at,
      };
    },
    detach(fileId: string, input: OwnedFile) {
      const owner = ownerFor(input);
      if (!owner) return false;
      return !!db
        .update(files)
        .set({ owner: null, scope: null, path: null })
        .where(and(eq(files.id, fileId), eq(files.project_id, input.project_id), eq(files.owner, owner)))
        .returning({ id: files.id })
        .get();
    },
  });
  return {
    ownedIds(projectId: string, extensionId: string, limit?: number) {
      const query = db
        .select({ id: files.id })
        .from(files)
        .where(and(eq(files.project_id, projectId), eq(files.owner, extensionId)));
      return limit === undefined ? query.all() : query.limit(limit).all();
    },
    attach: (input: ExtensionFileScope & { file_id: string }) =>
      withSqliteFile(db, input.file_id, () => writes.attach(input.file_id, input)),
    async list(input: ExtensionFileScope) {
      const owner = ownerFor(input);
      if (!owner) return [];
      return db
        .select(fileColumns)
        .from(files)
        .where(
          and(eq(files.project_id, input.project_id), eq(files.owner, owner), eq(files.scope, encodeFileScope(input))),
        )
        .orderBy(files.created_at, files.id)
        .all();
    },
    async getOwnedFile(input: OwnedFile) {
      const owner = ownerFor(input);
      if (!owner) return null;
      const file = db
        .select({ ...fileColumns, scope: files.scope })
        .from(files)
        .where(and(eq(files.id, input.file_id), eq(files.project_id, input.project_id), eq(files.owner, owner)))
        .get();
      if (!file?.scope) return null;
      const { scope, ...value } = file;
      const [scope_type, scope_id] = JSON.parse(scope) as [string, string | null];
      return { ...value, scope_type, scope_id };
    },
    detach: (input: OwnedFile) => withSqliteFile(db, input.file_id, () => writes.detach(input.file_id, input)),
  };
};
