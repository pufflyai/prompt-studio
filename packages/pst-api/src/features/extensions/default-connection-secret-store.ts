import { isExperimentalSqliteEnabled } from "pst-db/provider";
import { openConnectionSecretMetadata } from "./connection-secret-metadata";
import { type ConnectionSecretStore, createFileConnectionSecretStore } from "./connection-secret-store";
import {
  createKeychainConnectionSecretStore,
  type KeychainProvider,
  probeKeychain,
} from "./keychain-connection-secret-store";
import { secretFileReason } from "./secret-store-policy";

export const createConnectionSecretStore = async (input: {
  storageRoot: string;
  experimental?: boolean;
  provider?: KeychainProvider;
  signedRuntime?: boolean;
  env?: NodeJS.ProcessEnv;
  isReferenced?: (ref: string) => boolean | Promise<boolean>;
  onFallback?: (reason: "unsigned_runtime" | "configured_file" | "keychain_unavailable") => void;
}) => {
  const file = createFileConnectionSecretStore(input.storageRoot);
  if (!(input.experimental ?? isExperimentalSqliteEnabled())) return file;
  const fixedReason = secretFileReason(input);
  let keychain: ConnectionSecretStore | undefined;
  const pending = new Set<string>();
  let queue = Promise.resolve<unknown>(undefined);
  const serialize = <T>(action: () => Promise<T>) => {
    const next = queue.catch(() => {}).then(action);
    queue = next;
    return next;
  };
  let reported = false;
  const fallback = () => {
    if (!reported) input.onFallback?.(fixedReason ?? "keychain_unavailable");
    reported = true;
  };
  const migrate = async (keychain: ConnectionSecretStore) => {
    for (const ref of pending) {
      if (input.isReferenced && !(await input.isReferenced(ref))) {
        pending.delete(ref);
        continue;
      }
      const value = await file.get(ref);
      if (value === null) throw new Error("Missing file during connection secret migration");
      try {
        await keychain.set(value, ref);
        if ((await keychain.get(ref)) !== value) throw new Error("Secret damaged. File migration was not verified.");
        await file.delete(ref);
        pending.delete(ref);
      } catch (error) {
        // The app reports fallback and serves the original file until a later
        // refresh verifies this credential. Standalone callers can handle errors directly.
        if (!input.onFallback) throw error;
        fallback();
      }
    }
  };
  const refresh = async () => {
    if (fixedReason) return fallback();
    if (keychain && !pending.size) return;
    if (!keychain) {
      const metadata = await openConnectionSecretMetadata(input.storageRoot);
      const provider = input.provider ?? Bun.secrets;
      if (!(await probeKeychain(provider, metadata.state.homeId))) return fallback();
      for (const ref of await file.listRefs()) pending.add(ref);
      keychain = createKeychainConnectionSecretStore({ provider, metadata });
    }
    await migrate(keychain);
  };
  await refresh();
  const backend = (ref?: string) => (!keychain || (ref && pending.has(ref)) ? file : keychain);
  return {
    get: (ref) => serialize(() => backend(ref).get(ref)),
    set: (value, ref) => serialize(() => backend(ref).set(value, ref)),
    delete: (ref) =>
      serialize(async () => {
        await keychain?.delete(ref);
        await file.delete(ref);
        pending.delete(ref);
      }),
    // Include untouched orphan files for the normal credential reconciliation.
    listRefs: () =>
      serialize(async () => [...new Set([...(await file.listRefs()), ...((await keychain?.listRefs()) ?? [])])]),
    refresh: () => serialize(refresh),
    status: async () =>
      keychain && !pending.size
        ? { mode: "keychain" }
        : { mode: "file", reason: fixedReason ?? "keychain_unavailable" },
  } satisfies ConnectionSecretStore;
};
