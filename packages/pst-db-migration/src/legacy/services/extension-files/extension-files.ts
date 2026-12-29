import { and, eq } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { files } from "../../../db/schemas.pg";
import { getExtensionStorageOwner } from "../extension-storage/storage-owner";
import { fileColumns } from "../files/files";

interface ExtensionFileScope {
  project_id: string;
  extension_instance_id: string;
  scope_type: string;
  scope_id: string | null;
}
export const encodeFileScope = (scope: Pick<ExtensionFileScope, "scope_type" | "scope_id">) =>
  JSON.stringify([scope.scope_type, scope.scope_id]);
const ownerFor = async (
  db: Pick<DbClient, "select">,
  input: Pick<ExtensionFileScope, "project_id" | "extension_instance_id">,
) => {
  const owner = await getExtensionStorageOwner(db, input.extension_instance_id);
  return owner?.workbenchId === input.project_id ? owner.extensionId : null;
};
export const createExtensionFilesDBService = (db: DbClient) => {
  const list = async (input: ExtensionFileScope) => {
    const owner = await ownerFor(db, input);
    if (!owner) return [];
    return db
      .select(fileColumns)
      .from(files)
      .where(
        and(eq(files.project_id, input.project_id), eq(files.owner, owner), eq(files.scope, encodeFileScope(input))),
      )
      .orderBy(files.created_at, files.id);
  };
  return { list };
};
