import type { CorePreferenceKey, CorePreferenceRow, CorePreferenceSync, HistorySourceOwner } from "pstdio-db/sqlite";
import { jsonSchema } from "pstdio-sync-contracts";
import { recordId } from "../records/identity";
import type { SpaceHandle } from "../records/service";
import type { AppRecordsInput, RecordsOwner, RecordsService } from "../records/types";
import { historyOwnerKey } from "./history/identity";
import {
  devicePreference,
  localPreferenceKey,
  preferenceId,
  preferenceNamespace,
  preferenceProject,
  preferenceScope,
  storedPreference,
} from "./preferences-layout";

export interface PrivateRecordOwner {
  owner: HistorySourceOwner;
  signal: AbortSignal;
}
export const privateRecordSpace = (lease: PrivateRecordOwner) => ({
  ...lease,
  namespace: historyOwnerKey(lease.owner),
});
export type PrivateRecordSpace = ReturnType<typeof privateRecordSpace>;
export interface PreferenceTargets {
  projectId?: string;
  privateOwner?: PrivateRecordSpace;
}
export const createPreferenceStore = (
  input: Pick<AppRecordsInput, "local"> & {
    records: RecordsService;
    open: (owner: RecordsOwner) => Promise<SpaceHandle>;
    deviceChanged: () => void;
  },
) => {
  const owner = (sync: CorePreferenceSync, targets: PreferenceTargets): RecordsOwner => {
    if (!targets.projectId) throw new Error("Record-backed preferences require project context");
    if (sync === "personal" && !targets.privateOwner) throw new Error("private_owner_unavailable");
    return {
      projectId: targets.projectId,
      ownerId: "core",
      ...(sync === "personal" && {
        space: { type: "private", userId: targets.privateOwner!.namespace },
        signal: targets.privateOwner!.signal,
      }),
    };
  };
  const read = async (sync: CorePreferenceSync, key: CorePreferenceKey, targets: PreferenceTargets) => {
    if (sync === "device") return devicePreference(input.local.preferences.get(localPreferenceKey(key)));
    if (!targets.projectId || (sync === "personal" && !targets.privateOwner)) return null;
    return storedPreference((await input.records.forOwner(owner(sync, targets)).get(preferenceId(key)))?.value);
  };
  return {
    read,
    async write(
      key: CorePreferenceKey,
      value: unknown,
      sync: CorePreferenceSync,
      targets: PreferenceTargets,
      operation: string,
    ) {
      const json = jsonSchema.parse(value);
      if (sync === "device") {
        const row = devicePreference(input.local.preferences.set(localPreferenceKey(key), json))!;
        input.deviceChanged();
        return row;
      }
      const row: CorePreferenceRow = {
        ...key,
        value: json,
        sync,
        projectId: preferenceProject(key)!,
        updatedAt: new Date().toISOString(),
      };
      await input.records.forOwner(owner(sync, targets)).commit({
        operationId: operation,
        edits: [
          {
            id: preferenceId(key),
            kind: "preference",
            set: Object.fromEntries(
              Object.entries({ ...row, namespace: preferenceNamespace(key), present: true }).map(([field, value]) => [
                `/${field}`,
                value,
              ]),
            ),
          },
        ],
      });
      return row;
    },
    async clear(key: CorePreferenceKey, sync: CorePreferenceSync, targets: PreferenceTargets, operation: string) {
      if (sync === "device") {
        if (input.local.preferences.remove(localPreferenceKey(key))) input.deviceChanged();
        return;
      }
      if (!targets.projectId || (sync === "personal" && !targets.privateOwner) || !(await read(sync, key, targets)))
        return;
      await input.records.forOwner(owner(sync, targets)).commit({
        operationId: operation,
        edits: [
          {
            id: preferenceId(key),
            kind: "preference",
            set: { "/present": false },
            unset: ["/value"],
          },
        ],
      });
    },
    async page(
      key: Omit<CorePreferenceKey, "key"> & { keyPrefix?: string },
      sync: CorePreferenceSync,
      targets: PreferenceTargets,
      limit: number,
      after?: string,
    ) {
      if (sync === "device") {
        const page = input.local.preferences.query({
          scope: preferenceScope(key.scope),
          scope_id: key.scopeId,
          extension_id: key.extensionId,
          limit,
          afterKey: after,
          keyPrefix: key.keyPrefix,
        });
        return { rows: page.rows.map((row) => devicePreference(row)!), next: page.next };
      }
      if (!targets.projectId || (sync === "personal" && !targets.privateOwner)) return { rows: [], next: null };
      const bound = owner(sync, targets);
      const handle = await input.open(bound);
      await handle.store.durable();
      bound.signal?.throwIfAborted();
      const query = {
        kind: "core/preference",
        where: { namespace: preferenceNamespace(key), present: true },
        orderBy: "key",
        limit,
        ...(key.keyPrefix !== undefined && { prefix: { field: "key", value: key.keyPrefix } }),
      };
      const cursor =
        after === undefined
          ? undefined
          : ([after, recordId("core", preferenceId({ ...key, key: after }))] as [string, string]);
      const page = handle.store.query({ ...query, after: cursor });
      return { rows: page.rows.map((row) => storedPreference(row.val)!), next: page.next ? "more" : null };
    },
  };
};
