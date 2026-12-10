import { isExperimentalSqliteEnabled } from "pstdio-db/provider";
import { openConnectionSecretMetadata } from "./connection-secret-metadata";
import { type ConnectionSecretStore, createFileConnectionSecretStore } from "./connection-secret-store";
import {
  createKeychainConnectionSecretStore,
  type KeychainProvider,
  probeKeychain,
} from "./keychain-connection-secret-store";

const migrateFiles = async (file: ConnectionSecretStore, keychain: ConnectionSecretStore) => {
  const verified: string[] = [];
  for (const ref of await file.listRefs()) {
    const value = await file.get(ref);
    if (value === null) continue;
    await keychain.set(value, ref);
    if ((await keychain.get(ref)) !== value) throw new Error("Secret damaged. File migration was not verified.");
    verified.push(ref);
  }
  return verified;
};

export const createConnectionSecretStore = async (input: {
  storageRoot: string;
  experimental?: boolean;
  provider?: KeychainProvider;
  signedRuntime?: boolean;
  env?: NodeJS.ProcessEnv;
  onFallback?: (reason: "unsigned_runtime" | "configured_file" | "keychain_unavailable") => void;
}) => {
  const file = createFileConnectionSecretStore(input.storageRoot);
  if (!(input.experimental ?? isExperimentalSqliteEnabled())) return file;
  const env = input.env ?? process.env;
  const unsigned =
    input.signedRuntime === false ||
    (!input.provider && input.signedRuntime !== true && env.PSTDIO_SECRET_STORE !== "keychain");
  let fixedReason: "configured_file" | "unsigned_runtime" | undefined;
  if (env.PSTDIO_SECRET_STORE === "file") fixedReason = "configured_file";
  else if (unsigned) fixedReason = "unsigned_runtime";
  let mode: "file" | "keychain" = "file";
  let reason: "unsigned_runtime" | "configured_file" | "keychain_unavailable" | undefined = fixedReason;
  let active: ConnectionSecretStore = file;
  let queue = Promise.resolve<unknown>(undefined);
  const serialize = <T>(action: () => Promise<T>) => {
    const pending = queue.catch(() => {}).then(action);
    queue = pending;
    return pending;
  };
  let reported = false;
  const refresh = async () => {
    if (mode === "keychain") return;
    if (!fixedReason) {
      const metadata = await openConnectionSecretMetadata(input.storageRoot);
      const provider = input.provider ?? Bun.secrets;
      if (await probeKeychain(provider, metadata.state.homeId)) {
        const keychain = createKeychainConnectionSecretStore({ provider, metadata });
        const verified = await migrateFiles(file, keychain);
        active = keychain;
        mode = "keychain";
        reason = undefined;
        // Keep all files readable until every credential has verified in the next active store.
        for (const ref of verified) await file.delete(ref);
        return;
      }
      reason = "keychain_unavailable";
    }
    if (!reported) input.onFallback?.(reason!);
    reported = true;
  };
  await refresh();
  return {
    get: (ref) => serialize(() => active.get(ref)),
    set: (value, ref) => serialize(() => active.set(value, ref)),
    delete: (ref) =>
      serialize(async () => {
        await active.delete(ref);
        if (mode === "keychain") await file.delete(ref);
      }),
    listRefs: () => serialize(() => active.listRefs()),
    refresh: () => serialize(refresh),
    status: async () => ({ mode, ...(reason ? { reason } : {}) }),
  } satisfies ConnectionSecretStore;
};
