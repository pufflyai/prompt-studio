import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { z } from "zod";

/** Who gets Cloud: only accounts an operator granted, or everyone who can sign in. */
export const cloudAccessSchema = z.enum(["granted", "everyone"]).default("granted");
export type CloudAccess = z.infer<typeof cloudAccessSchema>;
export const readCloudAccess = (value: string | undefined) => {
  const access = cloudAccessSchema.safeParse(value || undefined);
  if (!access.success) throw new Error("CLOUD_ACCESS must be granted or everyone");
  return access.data;
};
export const cloudAccessSetting = "pstdio.cloud_access";

// Options in the address replace options given to the pool, so they have to travel in the address.
// It is edited as text because pg accepts addresses that URL refuses.
const withCloudAccess = (databaseUrl: string, access: CloudAccess) => {
  const own = databaseUrl.match(/[?&]options=([^&]*)/)?.[1];
  const options = `${own ? `${own}+` : ""}-c+${cloudAccessSetting}=${access}`;
  return `${databaseUrl}${databaseUrl.includes("?") ? "&" : "?"}options=${options}`;
};

// The manager shares the database server with the relay; a small pool queues bursts instead of
// exhausting the server's connection slots.
export const connectManager = (databaseUrl: string, poolMax = 4, cloudAccess: CloudAccess = "granted") => {
  if (!databaseUrl) throw new Error("Account authority requires a private PostgreSQL URL");
  // Every query on this connection sees the operator's choice, so no Cloud check can miss it.
  // Only "everyone" needs it, because some connection poolers refuse startup options.
  const connectionString = cloudAccess === "everyone" ? withCloudAccess(databaseUrl, cloudAccess) : databaseUrl;
  const pool = new Pool({ connectionString, max: poolMax });
  let closing: Promise<void> | undefined;
  return { db: drizzle(pool), close: () => (closing ??= pool.end()) };
};
export type ManagerDatabase = ReturnType<typeof connectManager>["db"];
export type ManagerTransaction = Parameters<Parameters<ManagerDatabase["transaction"]>[0]>[0];

export const migrateAccountManager = async (databaseUrl: string, migrationsFolder: string) => {
  const connection = connectManager(databaseUrl);
  try {
    await migrate(connection.db, { migrationsFolder });
  } finally {
    await connection.close();
  }
};
