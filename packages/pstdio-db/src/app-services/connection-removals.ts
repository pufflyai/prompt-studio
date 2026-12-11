import { and, eq, gte, lt } from "drizzle-orm";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { meta, projects } from "../db/schemas.sqlite";
import { createSqlitePreferencesService } from "../sqlite-services/local-state";
import { configuredCredentialKey, connectionCheckPreference, connectionPreference } from "./connection-values";
import type { CorePreferenceAdmission } from "./core-preferences";
import { type CredentialKey, createSqliteCredentialOperations } from "./credentials";

interface Removal {
  key: CredentialKey;
  secretRef: string | null;
}
const prefix = "connection:removal:";
const operationKey = (key: CredentialKey) =>
  `${prefix}${JSON.stringify([key.projectId, key.extensionId, key.contributionId])}`;
const parse = (value: unknown) => {
  const record = value as Partial<Removal> | null;
  const key = record?.key;
  if (
    !key ||
    (typeof key.projectId !== "string" && key.projectId !== null) ||
    typeof key.extensionId !== "string" ||
    typeof key.contributionId !== "string" ||
    (record.secretRef !== null && typeof record.secretRef !== "string")
  )
    throw new Error("Invalid connection removal metadata");
  return record as Removal;
};

export const createConnectionRemovals = (db: SqliteDbClient, core: CorePreferenceAdmission) => {
  const credentials = createSqliteCredentialOperations(db);
  const preferences = createSqlitePreferencesService(db);
  const complete = (receipt: Removal) =>
    db.transaction(
      (tx) => {
        const current = credentials.get(configuredCredentialKey(receipt.key));
        const removed =
          current && current.secret_ref === receipt.secretRef
            ? credentials.remove(configuredCredentialKey(receipt.key))
            : null;
        preferences.remove(connectionCheckPreference(receipt.key));
        tx.delete(meta)
          .where(eq(meta.key, operationKey(receipt.key)))
          .run();
        return removed ? [removed.secret_ref] : [];
      },
      { behavior: "immediate" },
    );
  const finish = async (receipt: Removal) => {
    // Project teardown owns its entire records file and cascades credential rows.
    if (
      receipt.key.projectId === null ||
      db.select({ id: projects.id }).from(projects).where(eq(projects.id, receipt.key.projectId)).get()
    )
      await core.remove(connectionPreference(receipt.key));
    return complete(receipt);
  };
  let recovering: Promise<void> | undefined;
  const recover = () =>
    (recovering ??= (async () => {
      while (true) {
        const page = db
          .select({ value: meta.value })
          .from(meta)
          .where(and(gte(meta.key, prefix), lt(meta.key, "connection:removal;")))
          .orderBy(meta.key)
          .limit(200)
          .all();
        if (!page.length) return;
        for (const { value } of page) {
          const receipt = parse(value);
          await core.withOwnerAdmission(receipt.key.extensionId, () => finish(receipt));
        }
      }
    })().finally(() => {
      recovering = undefined;
    }));
  return {
    recover,
    async remove(key: CredentialKey) {
      await recover();
      return core.withOwnerAdmission(key.extensionId, async () => {
        if (!(await core.get(connectionPreference(key)))) return null;
        // This security receipt is removed only after the ordered records and local metadata edits.
        const receipt: Removal = { key, secretRef: credentials.get(configuredCredentialKey(key))?.secret_ref ?? null };
        db.insert(meta)
          .values({ key: operationKey(key), value: receipt })
          .onConflictDoUpdate({ target: meta.key, set: { value: receipt } })
          .run();
        return finish(receipt);
      });
    },
  };
};
