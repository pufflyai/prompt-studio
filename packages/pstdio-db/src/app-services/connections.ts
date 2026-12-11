import { eq } from "drizzle-orm";
import type { ExtensionConnectionSignInScope } from "pstdio-api-contracts";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { JsonValue } from "pstdio-api-contracts/extension-kernel";
import type { SqliteDbClient } from "../db/connection.sqlite";
import { projects } from "../db/schemas.sqlite";
import type { ExtensionConnectionCheck } from "../db/sqlite-schema/credentials";
import { createSqlitePreferencesService } from "../sqlite-services/local-state";
import { createConnectionPages } from "./connection-pages";
import { createConnectionRemovals } from "./connection-removals";
import {
  type ConnectionConfiguration,
  configuredCredentialKey,
  connectionCheckPreference,
  connectionCheckValue,
  connectionPreference,
  credentialVersion,
} from "./connection-values";
import type { CorePreferenceAdmission, CorePreferenceRow } from "./core-preferences";
import {
  type CredentialKey,
  createSqliteCredentialOperations,
  createSqliteCredentialsAppService,
  credentialProvider,
  sharedCredentialKey,
} from "./credentials";

const canonicalKey = (key: CredentialKey) => ({ ...key, extensionId: canonicalExtensionId(key.extensionId) });
const selectRevocationCredential = (
  store: ReturnType<typeof createSqliteCredentialOperations>,
  input: CredentialKey,
  origin: string,
  signInScope?: ExtensionConnectionSignInScope,
) => {
  const sharedKey = sharedCredentialKey(input, origin);
  const globalKey = configuredCredentialKey({ ...input, projectId: null });
  const shared = signInScope === "global" ? null : store.get(sharedKey);
  const global = signInScope === "shared" ? null : store.get(globalKey);
  const sharedMatches = shared?.provider === origin;
  const globalMatches = global?.provider === origin;
  if (sharedMatches && globalMatches) return { status: "ambiguous" as const };
  if (!sharedMatches && !globalMatches) return { status: global ? ("wrong-origin" as const) : ("absent" as const) };
  return { status: "exact" as const, key: sharedMatches ? sharedKey : globalKey };
};

export const createSqliteExtensionConnectionsAppService = (db: SqliteDbClient, core: CorePreferenceAdmission) => {
  const credentials = createSqliteCredentialOperations(db);
  const device = createSqlitePreferencesService(db);
  const removals = createConnectionRemovals(db, core);
  const pages = createConnectionPages(db, core);
  const projectExists = (id: string | null) =>
    id === null || !!db.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get();
  const fromRow = (row: CorePreferenceRow) => {
    const config = row.value as unknown as ConnectionConfiguration;
    const key = {
      projectId: row.projectId,
      extensionId: row.extensionId,
      contributionId: row.key.slice("connection:".length),
    };
    const credential = credentials.resolve(configuredCredentialKey(key), credentialProvider(config.base_url));
    const check = device.get(connectionCheckPreference(key))?.value as
      | ReturnType<typeof connectionCheckValue>
      | undefined;
    return {
      ...config,
      project_id: key.projectId,
      extension_id: key.extensionId,
      contribution_id: key.contributionId,
      secret_ref: credential?.secret_ref ?? null,
      last_check_json:
        credential && check?.credentialVersion === credentialVersion(credential.secret_ref) ? check.check : null,
      credential_project_id: credential?.project_id,
      updated_at: row.updatedAt,
    };
  };
  const read = async (input: CredentialKey) => {
    if (!projectExists(input.projectId)) return null;
    const row = await core.get(connectionPreference(input));
    return row ? fromRow(row) : null;
  };
  const get = async (input: CredentialKey) => {
    await removals.recover();
    return read(canonicalKey(input));
  };
  const list = async (load: () => CorePreferenceRow[] | Promise<CorePreferenceRow[]>) => {
    await removals.recover();
    return (await load()).map(fromRow);
  };
  return {
    credentials: createSqliteCredentialsAppService(db),
    recover: removals.recover,
    get,
    async upsert(
      input: CredentialKey & {
        baseUrl: string;
        authType: "bearer" | "header";
        authHeaderName?: string | null;
        secretRef?: string | null;
        credentialProjectId?: string | null;
      },
    ) {
      await removals.recover();
      const key = canonicalKey(input);
      return core.withOwnerAdmission(key.extensionId, async () => {
        const address = connectionPreference(key);
        const previous = await core.get(address);
        const current = previous?.value as unknown as ConnectionConfiguration | undefined;
        const value: ConnectionConfiguration = {
          id: current?.id ?? crypto.randomUUID(),
          created_at: current?.created_at ?? new Date().toISOString(),
          config_json: current?.config_json ?? {},
          base_url: input.baseUrl,
          auth_type: input.authType,
          auth_header_name: input.authHeaderName ?? null,
        };
        // The configuration is durable before local credentials change. Exact-origin resolution
        // makes an interrupted rotation unavailable rather than sending the old secret elsewhere.
        await core.set({
          ...address,
          sync: key.projectId === null ? "device" : "team",
          value: value as unknown as JsonValue,
        });
        db.transaction(
          () => {
            if (input.secretRef) {
              const provider = credentialProvider(input.baseUrl);
              const target = configuredCredentialKey(key, input.credentialProjectId);
              const shared = key.projectId !== null && target.projectId === null;
              credentials.upsert({
                ...(shared ? sharedCredentialKey(target, provider) : target),
                provider,
                secretRef: input.secretRef!,
                authType: input.authType,
                authHeaderName: input.authHeaderName,
              });
              if (shared) credentials.remove(key);
            }
            device.remove(connectionCheckPreference(key));
          },
          { behavior: "immediate" },
        );
        return (await read(key))!;
      });
    },
    listByProject: (projectId: string) => list(() => pages.project(projectId)),
    listGlobal: () => list(pages.global),
    listAll: () => list(pages.all),
    listByExtension: (projectId: string, extensionId: string) =>
      list(() => pages.project(projectId, canonicalExtensionId(extensionId))),
    async listSavedSignIns() {
      await removals.recover();
      return credentials.listSavedSignIns();
    },
    remove: (input: CredentialKey) => removals.remove(canonicalKey(input)),
    async removeSharedCredential(input: CredentialKey, origin: string) {
      await removals.recover();
      return credentials.remove(sharedCredentialKey(canonicalKey(input), origin))?.secret_ref;
    },
    async removeCredentialAtOrigin(input: CredentialKey, origin: string, signInScope?: ExtensionConnectionSignInScope) {
      await removals.recover();
      return db.transaction(
        () => {
          const candidate = selectRevocationCredential(credentials, canonicalKey(input), origin, signInScope);
          if (candidate.status !== "exact") return candidate;
          const removed = credentials.remove(candidate.key);
          return removed
            ? { status: "removed" as const, secretRef: removed.secret_ref }
            : { status: "absent" as const };
        },
        { behavior: "immediate" },
      );
    },
    async recordCheck(
      input: CredentialKey,
      check: ExtensionConnectionCheck,
      expected: { id: string; base_url: string; secret_ref: string | null },
    ) {
      await removals.recover();
      if (!expected.secret_ref) return;
      const key = canonicalKey(input);
      return core.withOwnerAdmission(key.extensionId, async () => {
        const connection = await read(key);
        if (
          !connection ||
          connection.id !== expected.id ||
          connection.base_url !== expected.base_url ||
          connection.secret_ref !== expected.secret_ref
        )
          return;
        device.set(connectionCheckPreference(key), connectionCheckValue(check, expected.secret_ref!));
      });
    },
  };
};
