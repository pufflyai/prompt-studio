import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import { coreKinds } from "../core-records/kinds";
import { coreReadModelCatalog } from "../core-records/read-model-catalog";
import { ownerKey, requestHash } from "./identity";
import { recordKindDeclarations } from "./kind-declarations";
import { recordModelError } from "./read-model-inputs";
import type { RecordModelDeclarationPort } from "./read-model-types";
import type { RecordsOwner, RecordsService } from "./types";

export const coreModelCatalogHash = requestHash(coreReadModelCatalog);
export const coreModelKindSignature = requestHash(recordKindDeclarations("core", coreKinds));

/** Only this application's complete immutable Core source supplies admitted Core declarations. */
export const createCoreModelDeclarations = (
  records: Pick<RecordsService, "kindSignature">,
): RecordModelDeclarationPort => {
  const revision = (owner: RecordsOwner) => {
    if (owner.ownerId !== "core" || records.kindSignature(owner, coreKinds) !== coreModelKindSignature)
      throw recordModelError("model_source_changed", "The exact Core kind source is unavailable");
    return {
      type: "core-static-model-catalog",
      version: 1,
      catalogHash: coreModelCatalogHash,
      kindSignature: coreModelKindSignature,
      ownerId: "core",
      spaceKey: ownerKey(owner),
    };
  };
  const check = (owner: RecordsOwner, current: JsonObject) => {
    if (requestHash(current) !== requestHash(revision(owner)))
      throw recordModelError("model_source_changed", "The adopted Core catalog changed");
  };
  return {
    async capture(owner, signal) {
      owner.signal?.throwIfAborted();
      signal?.throwIfAborted();
      const current = revision(owner);
      const closed = Promise.resolve();
      return { bundles: structuredClone(coreReadModelCatalog), revision: current, close: () => closed };
    },
    check,
    checkAdmitted: check,
    watch(owner) {
      revision(owner);
      // This declaration source is immutable for the manager lifetime; real data watches belong to its engine.
      return () => {};
    },
  };
};
