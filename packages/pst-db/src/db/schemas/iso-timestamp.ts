import { customType } from "drizzle-orm/pg-core";
import { timestampToIso } from "../time";

export { timestampSortKey, timestampToIso } from "../time";
export const isoTimestamp = customType<{ data: string; driverData: string }>({
  dataType: () => "timestamp with time zone",
  fromDriver: timestampToIso,
});
