import { and, eq, gte, lt } from "drizzle-orm";
import { canonicalExtensionId, canonicalInstallName } from "pstdio-api-contracts/extension-host";
import { project_extensions as instances, installed_extension_sources as sources } from "../db/schemas.sqlite";
import { type CoreClient, now } from "./client";

type SourceInput = Pick<
  typeof sources.$inferInsert,
  "install_name" | "extension_id" | "display_name" | "source_kind" | "source_path"
> &
  Partial<
    Omit<
      typeof sources.$inferInsert,
      "install_name" | "extension_id" | "display_name" | "source_kind" | "source_path" | "created_at" | "updated_at"
    >
  >;
const instanceCondition = (projectId: string, sourceId: string) =>
  and(eq(instances.project_id, projectId), eq(instances.extension_ref, sourceId));

export const createSqliteExtensionsService = (db: CoreClient) => ({
  get: (id: string) => db.select().from(sources).where(eq(sources.id, id)).get() ?? null,
  list: () => db.select().from(sources).orderBy(sources.install_name).all(),
  listBySourcePrefix: (prefix: string) =>
    db
      .select()
      .from(sources)
      .where(and(gte(sources.source_path, prefix), lt(sources.source_path, `${prefix}\u{10ffff}`)))
      .orderBy(sources.source_path)
      .all(),
  register(input: SourceInput) {
    const stamp = now();
    const existing = db.select().from(sources).where(eq(sources.source_path, input.source_path)).get();
    const values = {
      ...input,
      extension_id: canonicalExtensionId(input.extension_id),
      install_name: canonicalInstallName(input.install_name),
      updated_at: stamp,
    };
    if (existing) return db.update(sources).set(values).where(eq(sources.id, existing.id)).returning().get()!;
    return db
      .insert(sources)
      .values({ ...values, id: input.id ?? crypto.randomUUID(), created_at: stamp })
      .returning()
      .get()!;
  },
  updateLoadState: (
    id: string,
    input: Partial<
      Pick<
        typeof sources.$inferInsert,
        "status" | "source_hash" | "loaded_revision" | "manifest_json" | "last_loaded_at" | "last_error_json"
      >
    >,
  ) =>
    db
      .update(sources)
      .set({ ...input, updated_at: now() })
      .where(eq(sources.id, id))
      .returning()
      .get() ?? null,
  listProject: (projectId: string) =>
    db.select().from(instances).where(eq(instances.project_id, projectId)).orderBy(instances.extension_ref).all(),
  enable(projectId: string, sourceId: string, config: Record<string, unknown> = {}) {
    const stamp = now();
    return db
      .insert(instances)
      .values({
        project_id: projectId,
        extension_ref: sourceId,
        config_json: config,
        created_at: stamp,
        updated_at: stamp,
      })
      .onConflictDoUpdate({
        target: [instances.project_id, instances.extension_ref],
        set: { enabled: true, config_json: config, updated_at: stamp },
      })
      .returning()
      .get()!;
  },
  setEnabled: (projectId: string, sourceId: string, enabled: boolean) =>
    db
      .update(instances)
      .set({ enabled, updated_at: now() })
      .where(instanceCondition(projectId, sourceId))
      .returning()
      .get() ?? null,
  updateConfiguration: (projectId: string, sourceId: string, config: Record<string, unknown>) =>
    db
      .update(instances)
      .set({ config_json: config, updated_at: now() })
      .where(instanceCondition(projectId, sourceId))
      .returning()
      .get() ?? null,
  removeProject: (projectId: string, sourceId: string) =>
    db.delete(instances).where(instanceCondition(projectId, sourceId)).returning().get() ?? null,
  remove: (id: string) => db.delete(sources).where(eq(sources.id, id)).returning().get() ?? null,
});
