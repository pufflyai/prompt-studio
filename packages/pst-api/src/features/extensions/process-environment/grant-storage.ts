import type { environmentCredentials } from "./credentials";
import { type ProcessEnvironmentGrant, readGrantFile, writeGrantFile } from "./grant-file";

const createGrantLoader = (
  path: string,
  cleanup: (grants: Map<string, ProcessEnvironmentGrant>, keys: string[]) => Promise<void>,
) => {
  let loaded: Promise<Map<string, ProcessEnvironmentGrant>> | undefined;
  return () => {
    if (!loaded) {
      const reading = readGrantFile(path).then(async ({ grants, pendingDeletes }) => {
        await cleanup(grants, pendingDeletes);
        return grants;
      });
      loaded = reading;
      void reading.catch(() => {
        if (loaded === reading) loaded = undefined;
      });
    }
    return loaded;
  };
};

export const grantStorage = (path: string, credentials: ReturnType<typeof environmentCredentials>) => {
  // Revocation and the opaque deletion list commit together. Failed Keychain
  // deletes are retried on the next grant write or host restart.
  let pendingDeletes: string[] = [];
  const cleanup = async (map: Map<string, ProcessEnvironmentGrant>, keys: string[]) => {
    if (!keys.length) return;
    pendingDeletes = await credentials.remove(keys);
    if (pendingDeletes.length < keys.length) {
      // A stale deletion list is safe to retry. Never roll back a committed grant.
      await writeGrantFile(path, map.values(), pendingDeletes).catch(() => {});
    }
  };
  const grants = createGrantLoader(path, cleanup);
  let writes = Promise.resolve();
  // The change reaches the shared map only once the file holds it, so a failed save changes nothing.
  const persist = (
    map: Map<string, ProcessEnvironmentGrant>,
    key: string,
    next: ProcessEnvironmentGrant | undefined,
    plan: ReturnType<typeof credentials.plan>,
    validate?: () => Promise<unknown>,
  ) => {
    const update = (target: Map<string, ProcessEnvironmentGrant>) =>
      next ? target.set(key, next) : target.delete(key);
    const write = writes.then(async () => {
      await validate?.();
      const saved = new Map(map);
      update(saved);
      // Journal new opaque accounts before writing any values. A crash or
      // rollback can then clean up every partial write without granting access.
      const rollback = [...pendingDeletes, ...plan.created];
      if (plan.created.length) await writeGrantFile(path, map.values(), rollback);
      const expired = [...pendingDeletes, ...plan.retired];
      try {
        await plan.stage();
        if (plan.created.length) await validate?.();
        await writeGrantFile(path, saved.values(), expired);
      } catch (error) {
        if (plan.created.length) await cleanup(map, rollback);
        throw error;
      }
      update(map);
      await cleanup(map, expired);
    });
    writes = write.catch(() => {});
    return write;
  };
  return { grants, persist };
};
