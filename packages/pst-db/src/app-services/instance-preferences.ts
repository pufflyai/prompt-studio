import { eq } from "drizzle-orm";
import type { JsonObject, JsonValue } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { project_extensions as instances, installed_extension_sources as sources } from "../db/schemas.sqlite";
import type { CorePreferenceAdmission, CorePreferenceRow } from "./core-preferences";
import { createSqliteExtensionOwners } from "./extension-owner";
import { projectExtensionId } from "./instance-row";
import { preferenceRows } from "./preference-pages";

type Instance = { project_id: string; extension_instance_id: string };
export const instancePreferenceResult = (row: CorePreferenceRow, instanceId: string) => ({
  project_id: row.projectId!,
  extension_instance_id: instanceId,
  updated_at: row.updatedAt,
  key: row.key.slice(row.key.indexOf(":") + 1),
  value: row.value as JsonObject,
});
const localInstanceOwners = (db: SqliteDbClient, projectId: string) => {
  const grouped = new Map<string, string[]>();
  for (const row of db
    .select({ ref: instances.extension_ref, owner: sources.extension_id })
    .from(instances)
    .innerJoin(sources, eq(instances.extension_ref, sources.id))
    .where(eq(instances.project_id, projectId))
    .all()) {
    const ids = grouped.get(row.owner) ?? [];
    ids.push(projectExtensionId(projectId, row.ref));
    grouped.set(row.owner, ids);
  }
  return grouped;
};
export const createInstancePreferenceStore = (
  db: SqliteDbClient,
  core: CorePreferenceAdmission,
  kind: "skill" | "automation",
) => {
  const owners = createSqliteExtensionOwners(db);
  const namespace = (input: Instance) => {
    const owner = owners.resolveInstance(input.extension_instance_id, input.project_id);
    return owner
      ? { scope: "project", scopeId: owner.projectId, extensionId: owner.extensionId, projectId: owner.projectId }
      : null;
  };
  const result = instancePreferenceResult;
  const listProject = async (projectId: string) => {
    const ownerInstances = localInstanceOwners(db, projectId);
    const rows = [];
    let after: string | undefined;
    do {
      const page = await core.queryProject({ projectId, keyPrefix: `${kind}:`, limit: 200, after });
      for (const row of page.rows) {
        if (row.scope !== "project" || row.scopeId !== projectId) continue;
        // Retained values remain canonical records; each local provider sees that same choice.
        for (const instanceId of ownerInstances.get(row.extensionId) ?? []) rows.push(result(row, instanceId));
      }
      if (page.next && page.next === after) throw new Error("Project preference page did not advance");
      after = page.next ?? undefined;
    } while (after);
    return rows;
  };
  return {
    async list(projectId: string, instanceId?: string) {
      if (instanceId === undefined) return listProject(projectId);
      const owner = namespace({ project_id: projectId, extension_instance_id: instanceId });
      return owner ? (await preferenceRows(core, owner, `${kind}:`)).map((row) => result(row, instanceId)) : [];
    },
    async get(input: Instance, key: string) {
      const owner = namespace(input);
      const row = owner ? await core.get({ ...owner, key: `${kind}:${key}` }) : null;
      return row ? result(row, input.extension_instance_id) : null;
    },
    async set(input: Instance, key: string, defaults: JsonObject, patch: JsonObject) {
      const owner = namespace(input);
      if (!owner) throw new Error("Extension instance not found in project");
      return core.withOwnerAdmission(owner.extensionId, async () => {
        const address = { ...owner, key: `${kind}:${key}` };
        const previous = await core.get(address);
        const value = {
          ...defaults,
          created_at: new Date().toISOString(),
          ...(previous?.value as JsonObject | undefined),
          ...patch,
        };
        const row = await core.set({ ...address, sync: "team", value: value as JsonValue });
        return result(row, input.extension_instance_id);
      });
    },
    async remove(input: Instance, key: string) {
      const owner = namespace(input);
      return owner ? !!(await core.remove({ ...owner, key: `${kind}:${key}` })) : false;
    },
  };
};
