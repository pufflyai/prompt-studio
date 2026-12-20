import { eq } from "drizzle-orm";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { JsonValue } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { sessions, workspaces } from "../db/schemas.sqlite";
import type { CorePreferenceKey, CorePreferenceRow, CorePreferenceSync, CorePreferences } from "./core-preferences";
import { createSqliteExtensionOwners } from "./extension-owner";
import { parseProjectExtensionId } from "./instance-row";

export type PreferenceOwner = { scope: string; scope_id: string; extension_id: string; project_id?: string | null };
export type PreferenceKey = PreferenceOwner & { key: string };
export type PreferenceInput = PreferenceKey & { value: unknown; sync: CorePreferenceSync; updated_at?: string };
const result = (row: CorePreferenceRow, extensionId: string) => ({
  scope: row.scope,
  scope_id: row.scopeId,
  extension_id: extensionId,
  key: row.key,
  value: row.value,
  sync: row.sync,
  project_id: row.projectId,
  updated_at: row.updatedAt,
});
export const createSqlitePreferenceOwnerResolver = (db: SqliteDbClient) => {
  const owners = createSqliteExtensionOwners(db);
  const projectOwner = async (input: PreferenceOwner, extensionId: string) => {
    let scopeId = input.scope_id;
    if (parseProjectExtensionId(scopeId)) {
      const owner = await owners.resolveInstance(scopeId, input.project_id ?? undefined);
      if (!owner || owner.extensionId !== extensionId) return null;
      scopeId = owner.projectId;
    }
    if (input.project_id && input.project_id !== scopeId) throw new Error("Preference belongs to another project");
    return { scope: input.scope, scopeId, extensionId, projectId: scopeId };
  };
  const entityOwner = (input: PreferenceOwner, extensionId: string) => {
    const table = input.scope === "workspace" ? workspaces : sessions;
    const row = db.select({ projectId: table.project_id }).from(table).where(eq(table.id, input.scope_id)).get();
    if (!row) return null;
    if (input.project_id && input.project_id !== row.projectId)
      throw new Error("Preference belongs to another project");
    return {
      scope: input.scope,
      scopeId: input.scope_id,
      extensionId,
      ...(row.projectId && { projectId: row.projectId }),
    };
  };
  const resolve = async (input: PreferenceOwner) => {
    const extensionId = input.extension_id ? canonicalExtensionId(input.extension_id) : "core";
    if (input.scope === "project") return projectOwner(input, extensionId);
    if (input.scope === "workspace" || input.scope === "session") return entityOwner(input, extensionId);
    return {
      scope: input.scope,
      scopeId: input.scope_id,
      extensionId,
      ...(input.project_id && { projectId: input.project_id }),
    };
  };
  return resolve;
};

export const createSqlitePreferencesAppService = (db: SqliteDbClient, core: CorePreferences) => {
  const resolve = createSqlitePreferenceOwnerResolver(db);
  const keyFor = async (input: PreferenceKey) => {
    const owner = await resolve(input);
    return owner ? ({ ...owner, key: input.key } satisfies CorePreferenceKey) : null;
  };
  return {
    resolveOwner: resolve,
    async get(input: PreferenceKey) {
      const key = await keyFor(input);
      const row = key ? await core.get(key) : null;
      return row ? result(row, input.extension_id) : null;
    },
    async list(input: PreferenceOwner) {
      const owner = await resolve(input);
      if (!owner) return [];
      const rows = [];
      let after: string | undefined;
      do {
        const page = await core.query({ ...owner, limit: 200, after });
        rows.push(...page.rows.map((row) => result(row, input.extension_id)));
        if (page.next && page.next === after) throw new Error("Preference page did not advance");
        after = page.next ?? undefined;
      } while (after);
      return rows;
    },
    async set(input: PreferenceInput) {
      const key = await keyFor(input);
      if (!key) throw new Error("Extension instance not found in project");
      return result(await core.set({ ...key, value: input.value as JsonValue, sync: input.sync }), input.extension_id);
    },
    async remove(input: PreferenceKey) {
      const key = await keyFor(input);
      return key ? !!(await core.remove(key)) : false;
    },
  };
};
