import { and, eq } from "drizzle-orm";
import { device_preferences, installed_extension_sources, project_extensions } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { projectExtensionRow } from "./instance-row";

// A default-tool choice belongs to this installation, survives uninstall, and leaves with the project.
const choiceKey = (projectId: string, extensionId: string) => ({
  scope: "project" as const,
  scope_id: projectId,
  project_id: projectId,
  extension_id: "core",
  key: `default-extension:${extensionId}`,
});
export const hasProjectDefaultChoice = (db: CoreClient, projectId: string, extensionId: string) => {
  const key = choiceKey(projectId, extensionId);
  return !!db
    .select({ key: device_preferences.key })
    .from(device_preferences)
    .where(
      and(
        eq(device_preferences.scope, key.scope),
        eq(device_preferences.scope_id, key.scope_id),
        eq(device_preferences.extension_id, key.extension_id),
        eq(device_preferences.key, key.key),
      ),
    )
    .get();
};
export const recordProjectDefaultChoice = (db: CoreClient, projectId: string, extensionId: string) =>
  db
    .insert(device_preferences)
    .values({ ...choiceKey(projectId, extensionId), value: true, updated_at: new Date().toISOString() })
    .onConflictDoNothing()
    .returning()
    .all();

export const adoptProjectDefault = (
  db: CoreClient,
  input: { projectId: string; extensionId: string; installedSourceId: string },
) =>
  db.transaction(
    (tx) => {
      const source = tx
        .select()
        .from(installed_extension_sources)
        .where(
          and(
            eq(installed_extension_sources.id, input.installedSourceId),
            eq(installed_extension_sources.extension_id, input.extensionId),
          ),
        )
        .get();
      if (!source) throw new Error("Default extension source is unavailable");
      if (!recordProjectDefaultChoice(tx, input.projectId, input.extensionId).length) return null;
      const providers = tx
        .select({ enabled: project_extensions.enabled })
        .from(project_extensions)
        .innerJoin(installed_extension_sources, eq(project_extensions.extension_ref, installed_extension_sources.id))
        .where(
          and(
            eq(project_extensions.project_id, input.projectId),
            eq(installed_extension_sources.extension_id, input.extensionId),
          ),
        )
        .all();
      if (providers.some(({ enabled }) => enabled)) return null;
      const stamp = new Date().toISOString();
      const instance = tx
        .insert(project_extensions)
        .values({
          extension_ref: source.id,
          project_id: input.projectId,
          enabled: true,
          created_at: stamp,
          updated_at: stamp,
        })
        .onConflictDoUpdate({
          target: [project_extensions.project_id, project_extensions.extension_ref],
          set: { enabled: true, updated_at: stamp },
        })
        .returning()
        .get()!;
      return projectExtensionRow(instance);
    },
    { behavior: "immediate" },
  );
