import { customType } from "drizzle-orm/pg-core";
import { timestampToIso } from "pst-db/migration";

export { timestampSortKey, timestampToIso } from "pst-db/migration";
export const isoTimestamp = customType<{ data: string; driverData: string }>({
  dataType: () => "timestamp with time zone",
  fromDriver: timestampToIso,
});
