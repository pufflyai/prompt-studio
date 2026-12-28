import { join } from "node:path";
import { openRecordStore } from "pst-db/test-fixtures";
import type { GroupCommit } from "pst-sync/records";
import { activityEntries, activityStorageOwner } from "../../features/activity/resource-activity-store";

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
  const entries = activityEntries("p", async () => ({
    read: store.read,
    async transaction(run) {
      for (let i = 0; i < 8; i++) {
        const at = store.revision();
        let staged: GroupCommit | undefined;
        // An identical append may win between the entry lookup and the
        // retry-key lookup. Only errors from a stable snapshot are final.
        try {
          const result = await run({
            read: store.read,
            hasRetry: async (scope, key) => store.hasPosition(JSON.stringify([scope, key])),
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
  }));
  return { get: entries.get, append: entries.append, incarnation: store.incarnation, [Symbol.dispose]: store.close };
}
