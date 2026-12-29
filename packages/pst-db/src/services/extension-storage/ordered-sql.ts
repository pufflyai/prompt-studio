import { and, eq } from "drizzle-orm";
import type { AnySQLiteColumn } from "drizzle-orm/sqlite-core";
import type { StorageOwner } from "pst-sync";
import type { DbClient } from "../../db/client";
import { storageOwnerKey } from "./storage-owner-key";

export type OrderedTransaction = Parameters<Parameters<DbClient["transaction"]>[0]>[0];
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
// JSON escapes NUL and lone surrogates before UTF-8, unlike storing arbitrary values directly in JSONB.
export const encodeOrderedJson = (value: unknown) => encoder.encode(JSON.stringify(value));
export const decodeOrderedJson = <T>(bytes: Uint8Array) => JSON.parse(decoder.decode(bytes)) as T;
export const orderedOwnerWhere = (
  table:
    | { owner_id: AnySQLiteColumn }
    | { id: AnySQLiteColumn; project_id: AnySQLiteColumn; extension_id: AnySQLiteColumn }
    | { workbench_id: AnySQLiteColumn; extension_id: AnySQLiteColumn },
  owner: StorageOwner,
) => {
  if ("owner_id" in table) return eq(table.owner_id, storageOwnerKey(owner));
  if ("project_id" in table) return eq(table.id, storageOwnerKey(owner));
  return and(eq(table.workbench_id, owner.workbenchId), eq(table.extension_id, owner.extensionId));
};
export const orderedAddress = (owner: StorageOwner) => ({ owner_id: storageOwnerKey(owner) });
