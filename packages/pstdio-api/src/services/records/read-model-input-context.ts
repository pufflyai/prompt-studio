import type { JsonObject, JsonValue } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionSettingsContext } from "../../features/extensions/extension-settings-service";

export interface RecordModelSourceRef {
  bundle: string;
  model: string;
  plan: string;
  field: string;
  limit: number;
}
export interface RecordModelSourceSnapshot {
  values: JsonValue[];
  revision: JsonObject;
  close(): Promise<void>;
}
/** Host-owned same-snapshot capability; it never crosses the public extension boundary. */
export interface RecordModelInputCaptureContext {
  readonly runtimeRevision: JsonObject;
  readonly settingsContext?: ExtensionSettingsContext;
  readModel(source: RecordModelSourceRef, options?: { signal?: AbortSignal }): Promise<RecordModelSourceSnapshot>;
}
