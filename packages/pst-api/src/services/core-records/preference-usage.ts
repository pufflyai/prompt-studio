import type { SpaceHandle } from "../records/service";
import type { LocalRecordServices, RecordsOwner } from "../records/types";
import type { PrivateRecordSpace } from "./preferences-store";

const projectSpaces = function* (local: LocalRecordServices, privateOwner?: PrivateRecordSpace) {
  let after: string | undefined;
  while (true) {
    const projects = local.projects.page(after, 200);
    for (const project of projects) {
      yield { projectId: project.id, ownerId: "core" } satisfies RecordsOwner;
      if (privateOwner)
        yield {
          projectId: project.id,
          ownerId: "core",
          space: { type: "private", userId: privateOwner.namespace },
          signal: privateOwner.signal,
        } satisfies RecordsOwner;
    }
    if (projects.length < 200) break;
    after = projects.at(-1)!.id;
  }
};

/** Local admission serializes the aggregate with writes; this is not a cross-file transaction. */
export const createPreferenceUsage = (input: {
  local: LocalRecordServices;
  exists: (owner: RecordsOwner) => boolean;
  open: (owner: RecordsOwner) => Promise<SpaceHandle>;
}) => {
  return async (extensionId: string, privateOwner?: PrivateRecordSpace, keyPrefix?: string) => {
    const total = input.local.preferences.usage(extensionId, { keyPrefix });
    for (const owner of projectSpaces(input.local, privateOwner)) {
      if (!input.exists(owner)) continue;
      const handle = await input.open(owner);
      await handle.store.durable();
      const query = {
        kind: "core/preference",
        where: { extensionId, present: true },
        ...(keyPrefix !== undefined && { prefix: { field: "key", value: keyPrefix } }),
      };
      total.bytes += handle.store.valueBytes(query, "value");
      total.entries += handle.store.countMatching(query) as number;
    }
    privateOwner?.signal.throwIfAborted();
    return total;
  };
};
