import type { JsonObject, RecordModelBinding, RecordReadModelBundle } from "pst-api-contracts/extension-kernel";
import type { ModelBundle, ReadModelEngine, Store } from "pstdio-records";
import type { MemoryRecordModelInputs } from "./memory-read-model-input-types";
import type { MemoryModelInputCapture } from "./memory-read-model-inputs";

export interface MemoryReadModelsInput {
  projectId: string;
  store: Store;
  owner: string;
  definitions: readonly RecordReadModelBundle[];
  inputs?: MemoryRecordModelInputs;
  ready(): Promise<void>;
  observe(): string;
  qualified(id: string): string;
  local(id: string): string;
  kindName(kind: string): string;
}
export type MemoryModelCurrent = {
  core: Awaited<ReturnType<ReadModelEngine["prepareRevision"]>>;
  inputs: Awaited<ReturnType<MemoryModelInputCapture["capture"]>>;
};
export interface MemoryModelBinding {
  id: RecordModelBinding;
  definition: ModelBundle;
  explicit: JsonObject;
  current: MemoryModelCurrent;
  lifetime: AbortController;
  consumer: boolean;
  refs: number;
  detach(): void;
  refresh?: Promise<void>;
  closing?: Promise<void>;
}
