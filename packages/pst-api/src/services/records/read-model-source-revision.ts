import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import { requestHash } from "./identity";
import { recordModelError } from "./read-model-inputs";
import { boundRecordModelOwner } from "./read-model-types";
import type { RecordsOwner } from "./types";

export const recordModelSourceScope = (owner: RecordsOwner) => requestHash(boundRecordModelOwner(owner));

/** Same existing Store only. No source body, file, account lookup or new handle enters token checks. */
export const checkRecordModelSources = (owner: RecordsOwner, clock: JsonObject, revision: JsonObject) => {
  if (
    revision.scope !== recordModelSourceScope(owner) ||
    !Array.isArray(revision.sources) ||
    !revision.sources.length ||
    revision.sources.some((source) => typeof source !== "string" || !/^[a-f0-9]{64}$/.test(source))
  )
    throw recordModelError("model_source_changed", "Missing exact model source witnesses");
  if (requestHash(revision.clock) !== requestHash(clock)) throw recordModelError("model_read_stale");
};
