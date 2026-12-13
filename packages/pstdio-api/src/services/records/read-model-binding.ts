import type { JsonObject, RecordModelBinding, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";
import type { ReadModelEngine } from "pstdio-records";
import type { RecordModelInputCaptureContext } from "./read-model-input-context";
import type { RecordModelInputSnapshot } from "./read-model-inputs";
import type { RecordModelDeclarationSnapshot } from "./read-model-types";

export type RecordModelEngineBinding = Awaited<ReturnType<ReadModelEngine["prepare"]>>;
export interface PreparedRecordModel {
  core: RecordModelEngineBinding;
  inputs: RecordModelInputSnapshot;
  generation: number;
  revision: JsonObject;
  context: RecordModelInputCaptureContext;
}
export interface RecordModelBindingState {
  id: RecordModelBinding;
  definition: RecordReadModelBundle;
  declaration: RecordModelDeclarationSnapshot;
  parameters: JsonObject;
  current: PreparedRecordModel;
  refs: number;
  lifetime: AbortController;
  admit: boolean;
  consumer: boolean;
  detach: () => void;
  refresh?: Promise<void>;
  closing?: Promise<void>;
}
