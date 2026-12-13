import type { JsonObject, RecordReadModelBundle } from "pstdio-api-contracts/extension-kernel";

export interface MemoryRecordModelInputSnapshot {
  parameters: JsonObject;
  revision: JsonObject;
  close(): Promise<void>;
}

/** A fixture's actual setting owner supplies values, checks and notifications together. */
export interface MemoryRecordModelInputs {
  capture(input: {
    bundle: RecordReadModelBundle;
    parameters: JsonObject;
    signal: AbortSignal;
  }): Promise<MemoryRecordModelInputSnapshot>;
  check(revision: JsonObject): void;
  watch(bundle: RecordReadModelBundle, changed: () => void): () => void;
}
