import type { Database } from "bun:sqlite";
import { nativeLookup } from "../native/metadata-key";
import type { NativeMetadata, NativeMetadataType } from "../native/metadata-types";
import type { StagedEntry } from "./types";

export const nativeMetadataOwner = (type: NativeMetadataType, lookup: string) =>
  JSON.stringify(["records-internal", type, lookup]);

export const nativeInventorySql =
  "SELECT owner, operation, expected FROM staged WHERE owner >= ? AND owner < ? AND (owner, operation) > (?, ?) ORDER BY owner, operation LIMIT 200";

/** Fixed-purpose native metadata access. Payloads are never stored in these rows. */
export const nativeMetadataPage = (db: Database, type: NativeMetadataType, lookup: string, after = "") => {
  const owner = nativeMetadataOwner(type, lookup);
  const rows = db
    .query<{ operation: string; expected: string }, [string, string]>(
      "SELECT operation, expected FROM staged WHERE owner = ? AND operation > ? ORDER BY operation LIMIT 200",
    )
    .all(owner, after);
  return rows.map((row) => {
    const data = JSON.parse(row.expected) as Pick<StagedEntry, "native">;
    if (!data.native || data.native.type !== type || data.native.id !== row.operation)
      throw new Error("Invalid typed native metadata");
    return structuredClone(data.native) as NativeMetadata;
  });
};

export const nativeMetadataInventoryPage = (db: Database, type: NativeMetadataType, after?: [string, string]) => {
  const prefix = `${JSON.stringify(["records-internal", type]).slice(0, -1)},`;
  const rows = db
    .query<{ owner: string; operation: string; expected: string }, [string, string, string, string]>(nativeInventorySql)
    .all(prefix, `${prefix}\uffff`, after?.[0] ?? "", after?.[1] ?? "");
  return rows.map(({ owner, operation, expected }) => {
    const value = (JSON.parse(expected) as Pick<StagedEntry, "native">).native;
    if (
      !value ||
      value.type !== type ||
      value.id !== operation ||
      nativeMetadataOwner(type, nativeLookup(value)) !== owner
    )
      throw new Error("Invalid typed native inventory identity");
    return { owner, operation, value: structuredClone(value) as NativeMetadata };
  });
};
