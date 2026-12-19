import type { JsonObject, RecordReadModelBundle, RecordReadModels } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionSettingsContext } from "../../features/extensions/extension-settings-service";
import type { RecordModelInputPort } from "./read-model-inputs";
import type { SpaceHandle } from "./service";
import type { RecordsOwner } from "./types";

export interface RecordModelDeclarationSnapshot {
  bundles: readonly RecordReadModelBundle[];
  /** Exact normalized-runtime source and revision, retained by this owned snapshot. */
  revision: JsonObject;
  /** Owned normalized setting definitions/defaults from this exact runtime source. */
  settingsContext?: ExtensionSettingsContext;
  close(): Promise<void>;
}
export interface RecordModelDeclarationPort {
  capture(owner: RecordsOwner, signal?: AbortSignal): Promise<RecordModelDeclarationSnapshot>;
  check(owner: RecordsOwner, revision: JsonObject): void;
  /** Private internally adopted pointer; pending eligibility alone must not satisfy this proof. */
  checkAdmitted?(owner: RecordsOwner, revision: JsonObject): void;
  watch(owner: RecordsOwner, changed: () => void): () => void;
}
export interface RecordReadModelManagerInput {
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  assertOwner(owner: RecordsOwner): void;
  observe(owner: RecordsOwner, space: SpaceHandle): string;
  valueRoot?(owner: RecordsOwner, space: SpaceHandle): string | undefined;
  declarations: RecordModelDeclarationPort;
  inputs?: RecordModelInputPort;
}
export type RecordModelPrepared = Awaited<ReturnType<RecordReadModels["prepare"]>>;
export const boundRecordModelOwner = (owner: RecordsOwner) => ({
  projectId: owner.projectId,
  ownerId: owner.ownerId,
  ...(owner.space ? { space: { ...owner.space } } : {}),
});
