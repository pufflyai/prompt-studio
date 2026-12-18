import type { NativeDocumentSource } from "pst-api-contracts";

export const isRecordFieldSource = (source: NativeDocumentSource | undefined) =>
  source?.kind === "record" || source?.kind === "collection";
