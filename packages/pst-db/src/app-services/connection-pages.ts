import { and, eq, isNull, sql } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { device_preferences } from "../db/schemas.sqlite";
import { createSqliteProjectsService } from "../sqlite-services/projects";
import type { CorePreferenceAdmission, CorePreferenceRow } from "./core-preferences";

export const createConnectionPages = (db: SqliteDbClient, core: CorePreferenceAdmission) => {
  const projects = createSqliteProjectsService(db);
  const project = async (projectId: string, extensionId?: string) => {
    const rows: CorePreferenceRow[] = [];
    let after: string | undefined;
    do {
      const page = await core.queryProject({ projectId, extensionId, keyPrefix: "connection:", limit: 200, after });
      rows.push(...page.rows.filter((row) => row.scope === "project" && row.scopeId === projectId));
      if (page.next && page.next === after) throw new Error("Connection preference page did not advance");
      after = page.next ?? undefined;
    } while (after);
    return rows;
  };
  const global = () => {
    const rows: CorePreferenceRow[] = [];
    let after: { extension_id: string; key: string } | undefined;
    while (true) {
      const page = db
        .select()
        .from(device_preferences)
        .where(
          and(
            eq(device_preferences.scope, "global"),
            eq(device_preferences.scope_id, ""),
            isNull(device_preferences.project_id),
            sql`${device_preferences.key} >= 'connection:' AND ${device_preferences.key} < 'connection;'`,
            after
              ? sql`(${device_preferences.extension_id}, ${device_preferences.key}) > (${after.extension_id}, ${after.key})`
              : undefined,
          ),
        )
        .orderBy(device_preferences.extension_id, device_preferences.key)
        .limit(200)
        .all();
      rows.push(
        ...page.map((row) => ({
          scope: row.scope,
          scopeId: row.scope_id,
          extensionId: row.extension_id,
          key: row.key,
          projectId: row.project_id,
          value: row.value as CorePreferenceRow["value"],
          sync: "device" as const,
          updatedAt: row.updated_at,
        })),
      );
      if (page.length < 200) return rows;
      after = page.at(-1)!;
    }
  };
  return {
    project: (projectId: string, extensionId?: string) =>
      projects.get(projectId) ? project(projectId, extensionId) : [],
    global,
    async all() {
      const rows = global();
      let after: string | undefined;
      while (true) {
        const page = projects.page(after, 200);
        for (const row of page) rows.push(...(await project(row.id)));
        if (page.length < 200) return rows;
        after = page.at(-1)!.id;
      }
    },
  };
};
