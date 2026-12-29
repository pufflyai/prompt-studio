import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { DbClient } from "../../../db/connection.pglite";
import type { ExtensionConnectionCheck } from "../../../db/schemas/credentials";
import { preferences } from "../../../db/schemas/preferences";
import type { JsonObject } from "../../../db/schemas/types";

import {
  type CredentialKey,
  createExtensionCredentialsDBService,
  credentialProvider,
  globalCredentialKey,
} from "./credentials";

type ConnectionKey = CredentialKey;
export interface ConnectionConfiguration {
  id: string;
  base_url: string;
  auth_type: "bearer" | "header";
  auth_header_name: string | null;
  config_json: JsonObject;
  created_at: string;
}
export const connectionPreference = ({ projectId, extensionId, contributionId }: ConnectionKey) => ({
  scope: projectId === null ? ("global" as const) : ("project" as const),
  scope_id: projectId ?? "",
  project_id: projectId,
  extension_id: extensionId,
  key: `connection:${contributionId}`,
  sync: projectId === null ? ("device" as const) : ("team" as const),
});
// Keep global configurations separate from shared credentials for project connections.
export const configuredCredentialKey = (key: ConnectionKey, projectId = key.projectId) =>
  key.projectId === null ? globalCredentialKey(key) : { ...key, projectId };
export const connectionCheckPreference = (key: ConnectionKey) => ({
  ...connectionPreference(key),
  key: `connection-check:${key.contributionId}`,
  sync: "device" as const,
});
const credentialVersion = (secretRef: string) => createHash("sha256").update(secretRef).digest("hex");
export const connectionCheckValue = (check: ExtensionConnectionCheck, secretRef: string) => ({
  credentialVersion: credentialVersion(secretRef),
  check,
});

const wherePreference = (key: ReturnType<typeof connectionPreference>) =>
  and(
    eq(preferences.scope, key.scope),
    eq(preferences.scope_id, key.scope_id),
    eq(preferences.extension_id, key.extension_id),
    eq(preferences.key, key.key),
  );
const whereKey = (key: ConnectionKey) => wherePreference(connectionPreference(key));
const connectionRows = sql`starts_with(${preferences.key}, 'connection:') AND ${preferences.scope} IN ('project', 'global')`;

export const createExtensionConnectionsDBService = (db: DbClient) => {
  const credentialStore = createExtensionCredentialsDBService(db);
  const fromRow = async (row: typeof preferences.$inferSelect) => {
    const config = row.value as ConnectionConfiguration;
    const key = {
      projectId: row.project_id,
      extensionId: row.extension_id,
      contributionId: row.key.slice("connection:".length),
    };
    const [credential, [check]] = await Promise.all([
      credentialStore.resolve(configuredCredentialKey(key), credentialProvider(config.base_url)),
      db
        .select({ value: preferences.value })
        .from(preferences)
        .where(wherePreference(connectionCheckPreference(key))),
    ]);
    const recorded = check?.value as ReturnType<typeof connectionCheckValue> | undefined;
    return {
      ...config,
      project_id: key.projectId,
      extension_id: key.extensionId,
      contribution_id: key.contributionId,
      secret_ref: credential?.secret_ref ?? null,
      last_check_json:
        credential && recorded?.credentialVersion === credentialVersion(credential.secret_ref) ? recorded.check : null,
      credential_project_id: credential?.project_id,
      updated_at: row.updated_at,
    };
  };
  const get = async (key: ConnectionKey) => {
    const [row] = await db.select().from(preferences).where(whereKey(key));
    return row ? fromRow(row) : null;
  };
  const list = async (condition?: ReturnType<typeof eq>) => {
    const rows = await db.select().from(preferences).where(and(connectionRows, condition));
    return Promise.all(rows.map(fromRow));
  };
  return {
    credentials: credentialStore,
    get,
    listGlobal: () => list(eq(preferences.scope, "global")),
    async remove(input: ConnectionKey) {
      return db.transaction(async (tx) => {
        const [removed] = await tx.delete(preferences).where(whereKey(input)).returning({ key: preferences.key });
        if (!removed) return null;
        await tx.delete(preferences).where(wherePreference(connectionCheckPreference(input)));
        const store = createExtensionCredentialsDBService(tx);
        const local = await store.remove(configuredCredentialKey(input));
        return local ? [local.secret_ref] : [];
      });
    },
  };
};
