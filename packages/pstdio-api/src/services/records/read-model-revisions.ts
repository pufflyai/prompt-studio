import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import { recordModelError, recordModelStale } from "./read-model-inputs";
import type { RecordReadModelManagerInput } from "./read-model-types";
import type { RecordsOwner } from "./types";

const object = (value: unknown): value is JsonObject => !!value && typeof value === "object" && !Array.isArray(value);
const synchronous = (run: () => unknown) => {
  if (run() !== undefined)
    throw recordModelError("model_source_changed", "Model revision checks must be synchronous metadata reads");
};

export const checkRecordModelRevision = (
  input: RecordReadModelManagerInput,
  owner: RecordsOwner,
  revision: JsonObject,
  checkModels?: (revision: JsonObject) => void,
) => {
  if (!object(revision.runtime) || !object(revision.inputs))
    throw recordModelError("model_source_changed", "Missing scoped model input revisions");
  synchronous(() => input.declarations.check(owner, revision.runtime as JsonObject));
  if (revision.modelSources !== undefined) {
    if (!object(revision.modelSources) || !checkModels)
      throw recordModelError("model_source_changed", "The model source owner is unavailable");
    synchronous(() => checkModels(revision.modelSources as JsonObject));
  }
  if (Object.keys(revision.inputs).length) {
    if (!input.inputs) throw recordModelError("model_source_changed", "Model input owner is unavailable");
    synchronous(() => input.inputs!.check(owner, revision.inputs as JsonObject));
  }
};

export const checkAdmittedRecordModelRevision = (
  input: RecordReadModelManagerInput,
  owner: RecordsOwner,
  revision: JsonObject,
) => {
  if (!input.declarations.checkAdmitted)
    throw recordModelError("model_source_changed", "The adopted runtime source owner is unavailable");
  synchronous(() => input.declarations.checkAdmitted!(owner, revision));
};

/** A binding cannot refresh onto a different declaration; retrying its retired source cannot progress. */
export const checkRefreshDeclaration = (
  input: RecordReadModelManagerInput,
  owner: RecordsOwner,
  revision: JsonObject,
) => {
  try {
    synchronous(() => input.declarations.check(owner, revision));
  } catch (error) {
    if (recordModelStale(error)) throw recordModelError("model_source_changed", "Prepare the current declaration");
    throw error;
  }
};
