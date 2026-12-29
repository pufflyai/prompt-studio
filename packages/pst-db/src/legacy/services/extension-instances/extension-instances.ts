import { and, eq } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import { project_extensions } from "../../../db/schemas.pg";
import { type ExtensionInstanceRow, projectExtensionRow, projectExtensionWhere } from "./project-extension-row";

type CreateInstanceInput = {
  installed_extension_id: string;
  scope_type: string;
  scope_id: string;
  display_name_override?: string | null;
  enabled?: boolean;
  config_json?: ExtensionInstanceRow["config_json"];
};
export const createExtensionInstancesDBService = (db: DbClient) => {
  const list = async (filters?: { scope_type?: string; scope_id?: string; installed_extension_id?: string }) => {
    if (filters?.scope_type && filters.scope_type !== "project") return [];
    const rows = await db
      .select()
      .from(project_extensions)
      .where(
        and(
          filters?.scope_id ? eq(project_extensions.project_id, filters.scope_id) : undefined,
          filters?.installed_extension_id
            ? eq(project_extensions.extension_ref, filters.installed_extension_id)
            : undefined,
        ),
      )
      .orderBy(project_extensions.created_at);
    return rows.map(projectExtensionRow);
  };
  const get = async (id: string) => {
    const [row] = await db.select().from(project_extensions).where(projectExtensionWhere(id));
    return row ? projectExtensionRow(row) : null;
  };
  const create = async (input: CreateInstanceInput) => {
    if (input.scope_type !== "project") throw new Error("Extension installations require a project.");
    const timestamp = new Date().toISOString();
    const [row] = await db
      .insert(project_extensions)
      .values({
        project_id: input.scope_id,
        extension_ref: input.installed_extension_id,
        display_name: input.display_name_override ?? null,
        enabled: input.enabled ?? true,
        config_json: input.config_json ?? {},
        created_at: timestamp,
        updated_at: timestamp,
      })
      .returning();
    return projectExtensionRow(row!);
  };
  const remove = async (id: string) => {
    const [row] = await db.delete(project_extensions).where(projectExtensionWhere(id)).returning();
    return row ? projectExtensionRow(row) : null;
  };
  return {
    list,
    get,
    create,
    remove,
  };
};
