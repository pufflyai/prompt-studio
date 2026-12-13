import { nativeMetadataOwner } from "../store/native-metadata";
import type { StoreReadView } from "../store/store";
import type { CommitBatch } from "../store/types";
import { nativeLookup } from "./metadata-key";
import type { NativeMetadata, NativeMetadataType } from "./metadata-types";

export { nativeFieldAddress, nativeLookup } from "./metadata-key";

type RowOf<T extends NativeMetadataType> = Extract<NativeMetadata, { type: T }>;
export const readNative = <T extends NativeMetadataType>(
  read: Pick<StoreReadView, "staged">,
  type: T,
  lookup: string,
  id: string,
) => {
  const value = read.staged(nativeMetadataOwner(type, lookup), id)?.native;
  if (!value) return undefined;
  if (value.type !== type || value.id !== id) throw new Error("Native metadata identity mismatch");
  return value as RowOf<T>;
};
export function* nativeRows<T extends NativeMetadataType>(
  read: Pick<StoreReadView, "nativeMetadataPage">,
  type: T,
  lookup: string,
) {
  let after = "";
  for (;;) {
    const page = read.nativeMetadataPage(type, lookup, after);
    for (const row of page) yield row as RowOf<T>;
    if (page.length < 200) return;
    after = page.at(-1)!.id;
  }
}

/** Fixed-purpose all-authority inventory; current signer selection never narrows real structural roots. */
export function* nativeInventory<T extends NativeMetadataType>(
  read: Pick<StoreReadView, "nativeMetadataInventoryPage">,
  type: T,
) {
  let after: [string, string] | undefined;
  for (;;) {
    const page = read.nativeMetadataInventoryPage(type, after);
    for (const entry of page) yield entry.value as RowOf<T>;
    if (page.length < 200) return;
    const last = page.at(-1)!;
    after = [last.owner, last.operation];
  }
}

/** One synchronous owning plan observes earlier native writes from that same plan. */
export class NativeOverlay {
  private readonly changes = new Map<string, NativeMetadata | null>();
  constructor(private readonly read: Pick<StoreReadView, "staged" | "nativeMetadataPage">) {}

  get<T extends NativeMetadataType>(type: T, lookup: string, id: string) {
    const key = JSON.stringify([type, lookup, id]);
    if (this.changes.has(key)) return (this.changes.get(key) ?? undefined) as RowOf<T> | undefined;
    return readNative(this.read, type, lookup, id);
  }

  rows<T extends NativeMetadataType>(type: T, lookup: string) {
    const result = new Map([...nativeRows(this.read, type, lookup)].map((row) => [row.id, row]));
    for (const [key, row] of this.changes) {
      const [changedType, changedLookup, id] = JSON.parse(key) as [string, string, string];
      if (changedType !== type || changedLookup !== lookup) continue;
      if (row) result.set(id, row as RowOf<T>);
      else result.delete(id);
    }
    return [...result.values()];
  }

  put(row: NativeMetadata) {
    this.changes.set(JSON.stringify([row.type, nativeLookup(row), row.id]), structuredClone(row));
  }

  remove(row: NativeMetadata) {
    if (row.type === "native-terminal-record") throw new Error("Native terminal facts require drained space teardown");
    this.changes.set(JSON.stringify([row.type, nativeLookup(row), row.id]), null);
  }

  patch() {
    const batch: CommitBatch = { stagedAdd: [], stagedRemove: [] };
    for (const [key, row] of this.changes) {
      const [type, lookup, id] = JSON.parse(key) as [NativeMetadataType, string, string];
      const owner = nativeMetadataOwner(type, lookup);
      if (row) batch.stagedAdd!.push({ owner, operation: id, expected: [], native: row });
      else batch.stagedRemove!.push({ owner, operation: id });
    }
    return batch;
  }
}
