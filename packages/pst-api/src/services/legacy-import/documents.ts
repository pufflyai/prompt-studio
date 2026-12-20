import { nativeTextTargetSchema } from "pstdio-api-contracts";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordSource } from "pstdio-db";
import { checkLimits, emptyRecord, type Store } from "pstdio-records";
import { kindName, recordId } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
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
    const schema = declared ? {} : recordKindDeclarations(extension, { document: { text: ["/text"] } });
    return { ownerId, extension, kind, schema, count };
  });
};

export async function* documentPages(store: Store, plan: RecordPlan) {
  for (const { ownerId, extension, kind, schema, count } of plan.documents) {
    store.registerKinds(schema);
    let copied = 0;
    for await (const source of plan.source.documentPages(plan.projectId, ownerId)) {
      const record = emptyRecord(recordId(extension, `document:${source.id}`), kind);
      record.val = { text: source.text };
      if (source.target) record.val.target = JSON.parse(JSON.stringify(nativeTextTargetSchema.parse(source.target)));
      record.texts!["/text"] = source.state;
      checkLimits([record]);
      yield [stamp(record)];
      copied++;
    }
    if (copied !== count) throw new Error("Legacy document count mismatch");
  }
}
