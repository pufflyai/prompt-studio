import { type NativeFieldBinding, nativeHash, nativeRecordAddress } from "./binding";
import type { NativeMetadata } from "./metadata-types";

export const nativeFieldAddress = (binding: Pick<NativeFieldBinding, "itemId" | "kind" | "path">) =>
  nativeHash(JSON.stringify([binding.itemId, binding.kind, binding.path]));

export const nativeLookup = (row: NativeMetadata) => {
  if (row.type === "native-terminal-record") return nativeRecordAddress(row.record);
  if (row.type === "native-carrier") return row.id;
  if (row.type === "native-origin") return row.producer;
  if (row.type === "native-intent") return row.lineageId;
  if (row.type === "native-source" || row.type === "native-requirement") return row.binding.itemId;
  return nativeFieldAddress(row.binding);
};
