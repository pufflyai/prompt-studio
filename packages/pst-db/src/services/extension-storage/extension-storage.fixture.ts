import { createDb, type DbClient } from "../../db/connection.pglite";
import { projects } from "../../db/schemas.pg";
import { createSqliteDb } from "../../db/sqlite/open";
import { createExtensionInstancesDBService } from "../extension-instances/extension-instances";
import { createInstalledExtensionSourcesDBService } from "../installed-extension-sources/installed-extension-sources";
import { createExtensionStorageDBService } from "./extension-storage";

export const populateExtensionStorageFixture = async <T extends DbClient>({
  db,
  close,
}: {
  db: T;
  close: () => Promise<void>;
}) => {
  const svc = createExtensionStorageDBService(db);
  const sources = createInstalledExtensionSourcesDBService(db);
  const instances = createExtensionInstancesDBService(db);
  const timestamp = new Date().toISOString();
  const projectAId = crypto.randomUUID();
  const projectBId = crypto.randomUUID();
  await db.insert(projects).values([
    { id: projectAId, name: "A", shorthand: "A", created_at: timestamp, updated_at: timestamp },
    { id: projectBId, name: "B", shorthand: "B", created_at: timestamp, updated_at: timestamp },
  ]);
  const installed = await sources.register({
    install_name: "ext.example",
    extension_id: "ext.example",
    display_name: "Example",
    source_kind: "local_path",
    source_path: "/builtin/example",
  });
  const a = await instances.create({
    installed_extension_id: installed.id,
    scope_type: "project",
    scope_id: projectAId,
  });
  const b = await instances.create({
    installed_extension_id: installed.id,
    scope_type: "project",
    scope_id: projectBId,
  });
  return { db, close, svc, projectAId, projectBId, instanceAId: a.id, instanceBId: b.id };
};

export async function openFixtureDatabase(options: { path: string }) {
  if (process.env.PSTDIO_TEST_DB_ENGINE === "sqlite") return createSqliteDb(options);
  return createDb(options);
}
export const createExtensionStorageFixture = async (path = ":memory:") =>
  populateExtensionStorageFixture(await createDb({ path }));
export const createSharedStorageFixture = async (path = ":memory:") =>
  populateExtensionStorageFixture(await openFixtureDatabase({ path }));
