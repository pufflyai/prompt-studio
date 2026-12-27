import { projectCollectionItemId, projectRecordId } from "@pstdio/sdk/data";
import { type ExtensionStorageApi, type JsonObject, type RecordView, savedViewsKind } from "@pstdio/sdk/extensions";
import { recoveryModel } from "./testing/run-recovery";

const queueKind = { indexes: [{ equality: ["released"] }] };
const queues = {
  "environment-claims": queueKind,
  "run-collectors": queueKind,
  "pending-run-logs": queueKind,
  "workspace-creations": queueKind,
  "environment-cleanups": queueKind,
  "recovery-admissions": queueKind,
};
export const cloudStorage = {
  kinds: {
    ...queues,
    view: savedViewsKind,
    runs: {
      upgrade: { prefix: "run:" },
      text: ["/command", "/summary/tail", "/summary/error", "/pendingError"],
      indexes: [{ orderBy: ["startedAt"] }],
    },
    settings: { upgrade: { kv: true } },
  },
  readModels: [recoveryModel],
} as const;

type CloudKind = Exclude<keyof typeof cloudStorage.kinds, "view">;
export async function cloudSlot({ records }: ExtensionStorageApi, kind: CloudKind, key: string) {
  const id =
    kind === "settings" || kind === "runs"
      ? projectRecordId(records.projectId, key)
      : projectCollectionItemId(records.projectId, kind, key);
  const row = await records.get(id);
  if (row && row.kind !== kind) throw new Error("Unexpected Cloud Control record kind.");
  return { records, id, kind, row };
}
export type CloudSlot = Awaited<ReturnType<typeof cloudSlot>>;

export async function writeCloud(
  { records, id, kind, row }: CloudSlot,
  replace: JsonObject,
  operationId: string = crypto.randomUUID(),
) {
  const result = await records.commit({
    operationId,
    conditional: true,
    localGuards: [{ id, at: row?.at ?? null }],
    edits: [{ id, kind, replace }],
  });
  return result.state !== "refused";
}

export async function preference<T = boolean>(store: ExtensionStorageApi, key: string) {
  const slot = await cloudSlot(store, "settings", key);
  return slot.row?.value.value as T | undefined;
}
export async function savePreference(store: ExtensionStorageApi, key: string, value: string | string[] | boolean) {
  const slot = await cloudSlot(store, "settings", key);
  if (!(await writeCloud(slot, { value }))) throw new Error("The Cloud Control setting changed. Try again.");
}

type WorkItem<T> = { slot: CloudSlot & { row: RecordView }; value: T };
export function workQueue<T extends object>(store: ExtensionStorageApi, kind: keyof typeof queues) {
  const open = async (key: string): Promise<WorkItem<T> | undefined> => {
    const slot = await cloudSlot(store, kind, key);
    const { row } = slot;
    if (!row || row.value.released === true) return;
    return { slot: { ...slot, row }, value: row.value.value as T };
  };
  async function reserve(key: string, value: T) {
    // A canceled setup can still queue cleanup. Claim an unused address
    // atomically before doing any reads that honor the caller's abort signal.
    const { records } = store;
    const id = projectCollectionItemId(records.projectId, kind, key);
    const replace = { value: value as JsonObject };
    if (await writeCloud({ id, records, kind, row: undefined }, replace)) return true;
    const slot = await cloudSlot(store, kind, key);
    if (slot.row?.value.released !== true) return false;
    return writeCloud(slot, replace);
  }
  // Claims can be used again. Keep the address after release so a delayed
  // worker cannot clear a newer reservation for the same environment.
  const release = ({ slot }: WorkItem<T>) => writeCloud(slot, { released: true });
  async function releaseMatching(key: string, value: T) {
    const current = await open(key);
    return current && Bun.deepEquals(current.value, value) ? release(current) : false;
  }
  async function entries() {
    const items: T[] = [];
    let after: string | undefined;
    do {
      const page = await store.records.query({ kind, where: { released: null }, limit: 100, after });
      for (const { value } of page.rows) items.push(value.value as T);
      after = page.next ?? undefined;
    } while (after);
    return items;
  }
  return {
    open,
    reserve,
    release,
    releaseMatching,
    entries,
    lookup: async (key: string) => (await open(key))?.value,
    revise: ({ slot }: WorkItem<T>, value: T) => writeCloud(slot, { value: value as JsonObject }),
  };
}
