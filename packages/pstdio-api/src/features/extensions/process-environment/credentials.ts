import { createHash } from "node:crypto";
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
    .update(JSON.stringify([path, grant.projectId, grant.extensionId, grant.sourceIdentity, name, ref]))
    .digest("hex");

export const environmentCredentials = (path: string, store: CredentialStore) => {
  const stage = async (
    next: ProcessEnvironmentGrant,
    sameSource: boolean,
    values: Record<string, string>,
    created: Record<string, string>,
    expired: Record<string, string>,
  ) => {
    const refs: Record<string, string> = Object.create(null);
    for (const name of next.names) {
      if (Object.hasOwn(values, name)) {
        const ref = crypto.randomUUID();
        await store.set(account(path, next, name, ref), values[name]!);
        created[name] = ref;
        refs[name] = ref;
      } else if (sameSource && Object.hasOwn(expired, name)) {
        refs[name] = expired[name]!;
        delete expired[name];
      }
    }
    if (Object.keys(refs).length) next.secretRefs = refs;
  };
  const remove = async (grant: ProcessEnvironmentGrant, refs: Record<string, string>) => {
    for (const [name, ref] of Object.entries(refs)) await store.delete(account(path, grant, name, ref));
  };
  return {
    async read(grant: ProcessEnvironmentGrant, names: string[]) {
      const entries: [string, string][] = [];
      for (const [name, ref] of Object.entries(grant.secretRefs ?? {})) {
        if (!names.includes(name)) continue;
        const value = await store.get(account(path, grant, name, ref));
        if (!value) throw new Error("Saved credential unavailable. Enter it again in Settings.");
        entries.push([name, value]);
      }
      return Object.fromEntries(entries);
    },
    async save(
      previous: ProcessEnvironmentGrant | undefined,
      next: ProcessEnvironmentGrant | undefined,
      values: Record<string, string>,
      commit: () => Promise<void>,
    ) {
      const expired = { ...previous?.secretRefs };
      const created: Record<string, string> = Object.create(null);
      try {
        if (next) {
          await stage(next, previous?.sourceIdentity === next.sourceIdentity, values, created, expired);
        }
        await commit();
      } catch (error) {
        if (next) await remove(next, created);
        throw error;
      }
      if (previous) await remove(previous, expired);
    },
  };
};
