import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "pstdio-records";
import type { KeychainProvider } from "../../features/extensions/keychain-connection-secret-store";
import type { NativeIssuerBackendInput } from "./backend";
import { NativeIssuerSecrets } from "./issuer-secrets";
import type { NativeIssuerRef, NativeIssuerScope } from "./types";

export const issuerScope: NativeIssuerScope = {
  replicaId: "device-replica",
  field: {
    projectId: "project",
    spaceKey: JSON.stringify(["https://manager.invalid", "account", "private"]),
    ownerId: "example",
    itemId: "example:item",
    kind: "example/item",
    path: "/body",
    lifetime: "source-lifetime",
  },
};

/** An isolated injected platform port; these tests never touch the user's OS credential store. */
export const issuerFixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "records-native-issuer-"));
  const entries = new Map<string, string>();
  const writes: string[] = [];
  const key = (entry: { service: string; name: string }) => JSON.stringify([entry.service, entry.name]);
  const provider: KeychainProvider = {
    async get(entry) {
      return entries.get(key(entry)) ?? null;
    },
    async set(entry) {
      writes.push(entry.name);
      entries.set(key(entry), entry.value);
    },
    async delete(entry) {
      return entries.delete(key(entry));
    },
  };
  const owners: NativeIssuerSecrets[] = [];
  const open = (options: Partial<NativeIssuerBackendInput> = {}) => {
    const owner = new NativeIssuerSecrets({ storageRoot: root, provider, env: {}, ...options });
    owners.push(owner);
    return owner;
  };
  const store = openStore({ path: join(root, "state.db"), schema: {} });
  const publish = async (ref: NativeIssuerRef) => {
    store.plan("commit", () => ({
      batch: {
        stagedAdd: [{ owner: "native-issuer-ref", operation: ref.scopeId, expected: [JSON.stringify(ref)] }],
      },
      value: undefined,
    }));
    await store.durable();
  };
  return {
    root,
    provider,
    entries,
    writes,
    open,
    store,
    publish,
    async close() {
      try {
        await Promise.all(owners.map((owner) => owner.close()));
      } finally {
        store.close();
        await rm(root, { force: true, recursive: true });
      }
    },
  };
};
