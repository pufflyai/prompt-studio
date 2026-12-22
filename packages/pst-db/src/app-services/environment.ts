import { and, eq } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { device_preferences as preferences } from "../db/schemas.sqlite";
import type { CoreClient } from "../sqlite-services/client";
import { createSqliteMetaService } from "../sqlite-services/local-state";

const key = { scope: "global", scope_id: "global", extension_id: "", key: "environment_id" } as const;
const receipt = "upgrade.environment-id";
const identity = (db: CoreClient) =>
  db
    .select({ value: preferences.value })
    .from(preferences)
    .where(
      and(
        eq(preferences.scope, key.scope),
        eq(preferences.scope_id, key.scope_id),
        eq(preferences.extension_id, key.extension_id),
        eq(preferences.key, key.key),
      ),
    )
    .get();

// Never add a row to the verified device preference copy during staging.
// The first app open consumes the receipt in the same commit as the identity.
export const bindSqliteUpgradeDevice = (db: SqliteDbClient, deviceId: string) => {
  const prior = identity(db);
  const meta = createSqliteMetaService(db);
  const staged = meta.get(receipt);
  if (
    !deviceId ||
    deviceId.includes("\0") ||
    (prior && prior.value !== deviceId) ||
    (staged !== null && staged !== deviceId)
  )
    throw new Error("Legacy project device mismatch");
  if (staged === null) meta.set(receipt, deviceId);
};

export const createSqliteEnvironmentAppService = (db: SqliteDbClient) => {
  let environment: Promise<{ environmentId: string }> | undefined;
  const load = async () =>
    db.transaction(
      (tx) => {
        const meta = createSqliteMetaService(tx);
        const staged = meta.get(receipt);
        const prior = identity(tx);
        const value = prior ? prior.value : (staged ?? crypto.randomUUID());
        if (typeof value !== "string" || !value || (staged !== null && staged !== value))
          throw new Error("Invalid local environment identity");
        if (!prior)
          tx.insert(preferences)
            .values({ ...key, value, updated_at: new Date().toISOString() })
            .run();
        if (staged !== null) meta.remove(receipt);
        return { environmentId: value };
      },
      { behavior: "immediate" },
    );
  return {
    get: () =>
      (environment ??= load().catch((error) => {
        environment = undefined;
        throw error;
      })),
  };
};
