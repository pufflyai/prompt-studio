import { createDb as createLegacyDb, type DbClient } from "../../../db/connection.pglite";
import { projects } from "../../../db/schemas.pg";
export const populateExtensionStorageFixture = async <T extends DbClient>({
  db,
  close,
}: {
  db: T;
  close: () => Promise<void>;
}) => {
  const timestamp = new Date().toISOString();
  const projectAId = crypto.randomUUID();
  const projectBId = crypto.randomUUID();
  await db.insert(projects).values([
    { id: projectAId, name: "A", shorthand: "A", created_at: timestamp, updated_at: timestamp },
    { id: projectBId, name: "B", shorthand: "B", created_at: timestamp, updated_at: timestamp },
  ]);
  return { db, close, projectAId, projectBId };
};

export const createExtensionStorageFixture = async (path = ":memory:") =>
  populateExtensionStorageFixture(await createLegacyDb({ path }));
