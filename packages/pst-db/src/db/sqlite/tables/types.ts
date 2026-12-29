export type JsonObject = Record<string, unknown>;

export type { ResourceRef } from "pst-api-contracts/extension-kernel";

import { customType } from "drizzle-orm/sqlite-core";
import { timestampSortKey, timestampToIso } from "../../time";
export const isoTimestamp = customType<{ data: string; driverData: string }>({
  dataType: () => "text",
  toDriver: (value) => timestampSortKey(value) + "Z",
  fromDriver: timestampToIso,
});
export const bytes = customType<{ data: Uint8Array; driverData: Uint8Array }>({ dataType: () => "blob" });
