import type { StoreReadView } from "../store/store";
import { type NativeEvidenceScope, nativeEvidenceScope } from "./binding";
import { type NativeEvidenceRef, nativeEvidenceKey } from "./evidence-types";
import { nativeInventory } from "./metadata";
import { type NativeIssuerReference, type NativeMetadata, nativeMetadataTypes } from "./metadata-types";

const rowEvidence = (row: NativeMetadata) => {
  switch (row.type) {
    case "native-source":
    case "native-origin":
    case "native-terminal-record":
      return [];
    case "native-basis":
      return [row.graph.file, row.canonical.file];
    case "native-lineage":
      return [row.rawFrame, row.draft?.file];
    case "native-intent":
      return [row.rawFrame, row.original.file, row.originalCondition?.file, row.draft?.file, row.body?.file];
    case "native-requirement":
      return [row.body.file, row.graph.file];
    case "native-carrier":
      return [
        row.body.file,
        row.graph.file,
        row.condition?.file,
        ...row.components.flatMap((part) => [part.rawFrame, part.draft.file]),
      ];
    case "native-transition":
      return [row.oldAccepted.file, row.witness.snapshot, ...row.witness.conditions.map((condition) => condition.file)];
    case "native-publish-intent":
      return [row.snapshot, row.oldAccepted.file, ...row.conditions.map((condition) => condition.file)];
  }
};

/** One Store's roots only. The home owner must still account for every open AND closed/private Store. */
export const captureNativeStoreReferences = (read: Pick<StoreReadView, "nativeMetadataInventoryPage">) => {
  const references = new Map<string, NativeEvidenceRef>();
  const issuers = new Map<string, NativeIssuerReference>();
  const scopes = new Map<string, NativeEvidenceScope>();
  const terminalRecords = new Map<string, Extract<NativeMetadata, { type: "native-terminal-record" }>>();
  for (const type of nativeMetadataTypes)
    for (const row of nativeInventory(read, type)) {
      if (row.type === "native-terminal-record") {
        terminalRecords.set(row.id, structuredClone(row));
        continue;
      }
      const scope = { field: row.binding, localAuthorityId: row.localAuthorityId };
      scopes.set(nativeEvidenceScope(scope), structuredClone(scope));
      if (row.type === "native-source") issuers.set(row.issuer.secretRef, structuredClone(row.issuer));
      for (const ref of rowEvidence(row)) if (ref) references.set(nativeEvidenceKey(ref), structuredClone(ref));
    }
  return { references, issuers, scopes, terminalRecords };
};
