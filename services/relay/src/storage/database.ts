import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { createDatabaseLeases } from "../database-leases";
import * as schema from "./document-schema";

// The relay opens three such pools plus single-connection control pools, a background connection and listeners,
// and shares the server with the manager. Small pools queue a burst instead of exhausting the server's connection slots.
export const defaultRelayPoolMax = 2;

export const connectRelay = (databaseUrl: string, poolMax = defaultRelayPoolMax) => {
  if (!databaseUrl) throw new Error("Relay storage requires a PostgreSQL URL");
  const client = new Pool({ connectionString: databaseUrl, max: poolMax });
  const leases = createDatabaseLeases(databaseUrl, [client]);
  return {
    db: drizzle(client, { schema }),
    run: <T>(action: (database: RelayDatabase) => Promise<T>, signal?: AbortSignal) =>
      leases.run(client, (connection) => action(drizzle(connection, { schema })), signal),
    close: leases.close,
  };
};

export type RelayDatabase = NodePgDatabase<typeof schema>;
export type RelayTransaction = Parameters<Parameters<RelayDatabase["transaction"]>[0]>[0];

export const migrateRelayStorage = async (databaseUrl: string, migrationsFolder: string) => {
  const connection = connectRelay(databaseUrl);
  try {
    await migrate(connection.db, { migrationsFolder });
  } finally {
    await connection.close();
  }
};
