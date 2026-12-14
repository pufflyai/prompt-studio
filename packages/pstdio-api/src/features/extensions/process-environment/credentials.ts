import { createHash } from "node:crypto";
import { ProcessEnvironmentUnavailableError } from "pstdio-extensions";
import type { ProcessEnvironmentGrant } from "./grant-file";

export interface CredentialStore {
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<unknown>;
}

const service = "studio.prompt.extension-environment";
export const systemCredentials: CredentialStore = {
  get: (name) => Bun.secrets.get({ service, name }),
  set: (name, value) => Bun.secrets.set({ service, name, value }),
  delete: (name) => Bun.secrets.delete({ service, name }),
};

const account = (path: string, grant: ProcessEnvironmentGrant, name: string, ref: string) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        path,
        grant.projectId,
        grant.extensionId,
        grant.credentialScope?.accountSource ?? grant.sourceIdentity,
        name,
        ref,
      ]),
    )
    .digest("hex");

// A name explicitly approved again at the same origin can reuse the saved
// value. Keep its original OS account key even when the grant is rewritten.
const keepAccounts = (previous: ProcessEnvironmentGrant | undefined, next: ProcessEnvironmentGrant) => {
  if (!previous?.secretRefs) return false;
  if (!previous.credentialScope) return previous.sourceIdentity === next.sourceIdentity;
  if (previous.credentialScope.origin !== next.credentialScope?.origin) return false;
  next.credentialScope.accountSource = previous.credentialScope.accountSource;
  return true;
};

export const environmentCredentials = (path: string, store: CredentialStore) => {
  const accounts = (grant: ProcessEnvironmentGrant, refs: Record<string, string>) =>
    Object.entries(refs).map(([name, ref]) => account(path, grant, name, ref));
  const remove = async (keys: string[]) => {
    const results = await Promise.allSettled(keys.map(async (key) => store.delete(key)));
    return keys.filter((_, index) => results[index]?.status === "rejected");
  };
  return {
    remove,
    async read(grant: ProcessEnvironmentGrant, names: string[]) {
      const entries: [string, string][] = [];
      for (const [name, ref] of Object.entries(grant.secretRefs ?? {})) {
        if (!names.includes(name)) continue;
        const value = await store.get(account(path, grant, name, ref)).catch(() => null);
        if (!value)
          throw new ProcessEnvironmentUnavailableError("Saved credential unavailable. Enter it again in Settings.");
        entries.push([name, value]);
      }
      return Object.fromEntries(entries);
    },
    plan(
      previous: ProcessEnvironmentGrant | undefined,
      next: ProcessEnvironmentGrant | undefined,
      values: Record<string, string>,
    ) {
      const expired = { ...previous?.secretRefs };
      const refs: Record<string, string> = Object.create(null);
      const writes = new Map<string, string>();
      if (next) {
        const keep = keepAccounts(previous, next);
        for (const name of next.names) {
          if (Object.hasOwn(values, name)) {
            const ref = crypto.randomUUID();
            refs[name] = ref;
            writes.set(account(path, next, name, ref), values[name]!);
          } else if (keep && Object.hasOwn(expired, name)) {
            refs[name] = expired[name]!;
            delete expired[name];
          }
        }
        if (Object.keys(refs).length) next.secretRefs = refs;
        else delete next.credentialScope;
      }
      return {
        created: [...writes.keys()],
        retired: previous ? accounts(previous, expired) : [],
        async stage() {
          for (const [key, value] of writes) await store.set(key, value);
        },
      };
    },
  };
};
