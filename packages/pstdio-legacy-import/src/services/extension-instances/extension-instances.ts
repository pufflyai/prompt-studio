import { and, eq, exists, inArray, sql } from "drizzle-orm";
import type { DbClient } from "../../db/connection.pglite";
import { installed_extension_sources, project_extensions } from "../../db/schemas.pg";
import { type ActivationInput, activateProjectSources as activateProjectSourcesImpl } from "./activate-project-sources";
import { adoptProjectDefault, hasProjectDefaultChoice, recordProjectDefaultChoice } from "./project-defaults";
import {
  type ExtensionInstanceRow,
  parseProjectExtensionId,
  projectExtensionRow,
  projectExtensionWhere,
} from "./project-extension-row";

export type CreateInstanceInput = {
  installed_extension_id: string;
  scope_type: string;
  scope_id: string;
  display_name_override?: string | null;
  enabled?: boolean;
  config_json?: ExtensionInstanceRow["config_json"];
};
export type UpdateInstanceInput = {
  enabled?: boolean;
  display_name_override?: string | null;
  config_json?: ExtensionInstanceRow["config_json"];
  diagnostics_json?: ExtensionInstanceRow["diagnostics_json"];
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
  const findByScopeInstalledSource = async (scopeType: string, scopeId: string, installedExtensionId: string) => {
    if (scopeType !== "project") return null;
    const [row] = await db
      .select()
      .from(project_extensions)
      .where(
        and(eq(project_extensions.project_id, scopeId), eq(project_extensions.extension_ref, installedExtensionId)),
      );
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
  const update = async (id: string, input: UpdateInstanceInput) => {
    const { display_name_override, ...value } = input;
    const [row] = await db
      .update(project_extensions)
      .set({
        ...value,
        ...(display_name_override !== undefined ? { display_name: display_name_override } : {}),
        updated_at: new Date().toISOString(),
      })
      .where(projectExtensionWhere(id))
      .returning();
    return row ? projectExtensionRow(row) : null;
  };
  const claimProjectExtensionProvider = async (input: {
    extensionId: string;
    instanceId: string;
    projectId: string;
    expectedProvider?: string;
  }) => {
    const key = parseProjectExtensionId(input.instanceId);
    if (!key || key.projectId !== input.projectId) throw new Error("Extension provider does not belong to project.");
    const matchingSources = db
      .select({ id: installed_extension_sources.id })
      .from(installed_extension_sources)
      .where(eq(installed_extension_sources.extension_id, input.extensionId));
    const expected = input.expectedProvider && parseProjectExtensionId(input.expectedProvider);
    if (input.expectedProvider && (!expected || expected.projectId !== input.projectId))
      throw new Error("Expected extension provider does not belong to project.");
    const active = expected
      ? exists(
          db
            .select({ id: project_extensions.extension_ref })
            .from(project_extensions)
            .where(
              and(
                eq(project_extensions.project_id, input.projectId),
                eq(project_extensions.extension_ref, expected.extensionRef),
                eq(project_extensions.enabled, true),
                inArray(project_extensions.extension_ref, matchingSources),
              ),
            ),
        )
      : undefined;
    const rows = await db
      .update(project_extensions)
      .set({
        enabled: sql`case when ${project_extensions.extension_ref} = ${key.extensionRef} then true else false end`,
        // Keep all siblings in the atomic claim, but preserve the last change
        // time of providers that were already inactive.
        updated_at: sql`case when ${project_extensions.enabled} or ${project_extensions.extension_ref} = ${key.extensionRef}
          then ${new Date().toISOString()} else ${project_extensions.updated_at} end`,
      })
      .where(
        and(
          eq(project_extensions.project_id, input.projectId),
          inArray(project_extensions.extension_ref, matchingSources),
          active,
        ),
      )
      .returning();
    return rows.map(projectExtensionRow);
  };
  const remove = async (id: string) => {
    const [row] = await db.delete(project_extensions).where(projectExtensionWhere(id)).returning();
    return row ? projectExtensionRow(row) : null;
  };
  return {
    list,
    get,
    findByScopeInstalledSource,
    create,
    update,
    claimProjectExtensionProvider,
    activateProjectSources: (inputs: ActivationInput[]) => activateProjectSourcesImpl(db, inputs),
    adoptProjectDefault: (input: Parameters<typeof adoptProjectDefault>[1]) => adoptProjectDefault(db, input),
    hasProjectDefaultChoice: (projectId: string, extensionId: string) =>
      hasProjectDefaultChoice(db, projectId, extensionId),
    recordProjectDefaultChoice: async (projectId: string, extensionId: string) => {
      await recordProjectDefaultChoice(db, projectId, extensionId);
    },
    remove,
  };
};
