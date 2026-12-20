import { assetReferenceSchema } from "pstdio-api-contracts";
import { checkLimits, emptyRecord, type JsonObject, type Store } from "pstdio-records";
import { importTextFileAsset } from "pstdio-storage";
import { recordId } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";
import { parseRecordSkill } from "../records-skills/values";
import type { RecordPlan } from "./record-stage";
import { stamp } from "./record-values";

const skillOwner = "pstdio.skill-browser";
export const skillKind = `${skillOwner}/skill`;
const schema = recordKindDeclarations(skillOwner, { skill: { indexes: [{ equality: ["name"] }] } });

export async function* skillPages(store: Store, plan: RecordPlan) {
  if (!plan.skillCount) return;
  store.registerKinds(schema);
  const owner = { workbenchId: plan.projectId, extensionId: skillOwner };
  let copied = 0;
  for await (const page of plan.source.skillPages(plan.projectId)) {
    const records = [];
    for (const { id, name, description, files } of page) {
      const record = emptyRecord(recordId(skillOwner, `skill:${id}`), skillKind);
      const entries: [string, JsonObject][] = [];
      for (const file of files) {
        const asset = await importTextFileAsset(plan.storageRoot, owner, { ...file, byteLength: Number(file.size) });
        entries.push([file.path!, { $asset: assetReferenceSchema.parse(asset) }]);
      }
      record.val = { name, description, files: Object.fromEntries(entries) };
      parseRecordSkill(record.val);
      checkLimits([record]);
      records.push(stamp(record));
    }
    copied += records.length;
    yield records;
  }
  if (copied !== plan.skillCount) throw new Error("Legacy project skill count mismatch");
}
