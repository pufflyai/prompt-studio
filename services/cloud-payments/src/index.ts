import { resolve } from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { migrateAccountManager as migrateManager } from "pst-account-manager";
import { connectManager } from "pst-account-manager/extension";

/**
 * Has the name of the manager's own migration, so a deployment only changes its image to add payments. The tables of
 * payments have their own history in the same database.
 */
export const migrateAccountManager = async (
  databaseUrl: string,
  migrationsFolder: string,
  paymentsFolder = resolve(migrationsFolder, "../drizzle-payments"),
) => {
  await migrateManager(databaseUrl, migrationsFolder);
  const connection = connectManager(databaseUrl, 1);
  try {
    await migrate(connection.db, { migrationsFolder: paymentsFolder, migrationsTable: "cloud_payments_migrations" });
  } finally {
    await connection.close();
  }
};
