import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { openRecordStore } from "pst-db/test-fixtures";
import type { GroupCommit } from "pst-sync/records";
import type { StorageQueryPage, StorageRecordQuery } from "pst-sync-contracts";
import { z } from "zod";
import {
  activityStorageOwner,
  createResourceActivityStore,
  resourceActivityIndexes,
} from "../../features/activity/resource-activity-store";

type ActivityService = Parameters<typeof createResourceActivityStore>[0];
const condition = (name: string) => z.strictObject({ field: z.literal(name), op: z.literal("eq"), value: z.string() });
const retryQuery = z.strictObject({
  index: z.literal("activity"),
  fields: z.tuple([]),
  limit: z.literal(1),
  where: z.strictObject({ all: z.tuple([condition("scope"), condition("retryKey")]) }),
});
export function validateActivity(input: Parameters<ActivityService["installIndexes"]>[0][number]) {
  if (
    !input.hostManaged ||
    !isDeepStrictEqual(input.owner, activityStorageOwner("p")) ||
    !isDeepStrictEqual(input.definitions, resourceActivityIndexes)
  )
    throw Error("Unsupported Activity indexes");
}
type Writer = {
  read: ReturnType<typeof openRecordStore>["read"];
  query: (input: StorageRecordQuery) => Promise<StorageQueryPage>;
  commit: (group: GroupCommit) => Promise<void>;
};

function stage(group: GroupCommit, previous?: GroupCommit) {
  if (previous) throw Error("Expected one activity entry");
  if (group.edits.length !== 1) throw Error("Expected one activity entry");
  const { asset, ...edit } = group.edits[0]!;
  if (asset !== undefined) throw Error("Unsupported Activity asset");
  return { ...group, edits: [edit] };
}

export function openChanges(root: string) {
  const store = openRecordStore({
    authority: "local",
    scope: { ...activityStorageOwner("p"), accountId: "account" },
    path: join(root, "activity.sqlite"),
    layout: "changes/1",
    project(value, id) {
      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        value.kind !== "change" ||
        typeof value.retryKey !== "string" ||
        typeof value.scope !== "string" ||
        id !== `entry/${value.id}`
      )
        throw Error("Unsupported Activity entry");
      return { position: JSON.stringify([value.scope, value.retryKey]), group: "change", fields: {} };
    },
    verifyComplete: async () => {
      throw Error("Activity files unavailable");
    },
  });
  const unchanged = (at: string, staged: GroupCommit | undefined) =>
    store.revision() === at && (!staged || store.appendAtRevision(staged, at));
  const query = async (input: StorageRecordQuery) => {
    const {
      where: {
        all: [scope, key],
      },
    } = retryQuery.parse(input);
    const id = store.firstAt(JSON.stringify([scope.value, key.value]));
    const revision = store.revision();
    return {
      revision,
      cursor: null,
      records: id ? [{ recordId: id, revision: (await store.read(id)).revision, fields: {} }] : [],
    };
  };
  const records = {
    read: store.read,
    async transaction<T>(run: (locked: Writer) => Promise<T>) {
      for (let i = 0; i < 8; i++) {
        const at = store.revision();
        let staged: GroupCommit | undefined;
        // An identical append may win between the entry lookup and the
        // retry-key lookup. Only errors from a stable snapshot are final.
        try {
          const result = await run({
            read: store.read,
            query,
            commit: async (group) => {
              staged = stage(group, staged);
            },
          });
          if (await unchanged(at, staged)) return result;
        } catch (error) {
          if (store.revision() === at) throw error;
        }
      }
      throw Error("Concurrent activity change");
    },
  };
  const open = async ({ owner }: Parameters<ActivityService["open"]>[0]) => {
    if (!isDeepStrictEqual(owner, activityStorageOwner("p"))) throw Error("Unknown Activity owner");
    return { records };
  };
  const installIndexes: ActivityService["installIndexes"] = async (owners, validate) => {
    for (const input of owners) validateActivity(input);
    validate?.();
  };
  const entries = createResourceActivityStore({ open, installIndexes } as unknown as ActivityService, "p");
  return {
    open,
    get: entries.get,
    append: entries.append,
    incarnation: store.incarnation,
    [Symbol.dispose]: store.close,
  };
}
