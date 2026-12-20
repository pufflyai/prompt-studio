import { nativeTextTargetSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { LegacyRecordSource } from "pst-db";
import { checkLimits, emptyRecord, type Store } from "pstdio-records";
import { kindName, recordId } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
import { artifactDocumentKind } from "../shared-files/artifact-storage";
import type { RecordPlan } from "./record-stage";
import { type RecordOwner, stamp } from "./record-values";

export const documentPlan = async (source: LegacyRecordSource, projectId: string, owners: RecordOwner[]) => {
  const groups = await source.documentGroups(projectId);
  return groups.map(({ ownerId, count }) => {
    const owner = owners.find((o) => o.id === ownerId);
    if (!owner || owner.extensionId === "pstdio") throw new Error("Unresolved legacy native document owner");
    const extension = canonicalExtensionId(owner.extensionId);
    const kind = kindName(extension, "document");
    const declared = owner.schema[kind];
    if (declared && !declared.text?.includes("/text")) throw new Error("Legacy document requires collaborative text");
    const artifactKind = kindName(extension, artifactDocumentKind);
    const schema = recordKindDeclarations(extension, {
      ...(declared ? {} : { document: { text: ["/text"] } }),
      [artifactDocumentKind]: { text: ["/text"] },
    });
    return { ownerId, extension, kind, artifactKind, schema, count };
  });
};

export async function* documentPages(store: Store, plan: RecordPlan) {
  const unbound = new Map(plan.artifactBindings);
  for (const { ownerId, extension, kind, artifactKind, schema, count } of plan.documents) {
    store.registerKinds(schema);
    let copied = 0;
    for await (const source of plan.source.documentPages(plan.projectId, ownerId)) {
      const id = recordId(extension, `document:${source.id}`);
      const binding = unbound.get(id);
      if (binding && binding.generation !== source.generation)
        throw new Error("Unrelated legacy artifact editor history");
      const record = emptyRecord(id, binding ? artifactKind : kind);
      record.val = { text: source.text, ...(binding ? { file: binding.file, key: source.id } : {}) };
      unbound.delete(id);
      if (source.target) record.val.target = JSON.parse(JSON.stringify(nativeTextTargetSchema.parse(source.target)));
      record.texts!["/text"] = source.state;
      checkLimits([record]);
      yield [stamp(record)];
      copied++;
    }
    if (copied !== count) throw new Error("Legacy document count mismatch");
  }
  if (unbound.size) throw new Error("Missing legacy artifact editor history");
}
