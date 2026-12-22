import { type ExtensionDiagnostic, pageLimit, type Skill } from "pst-api-contracts";
import type { ExtensionAssetsApi, Records } from "pst-api-contracts/extension-kernel";
import { AssetIntegrityError } from "pst-storage";
import { type RecordSkillSource, readRecordSkill } from "./read";
import { InvalidRecordSkill, parseRecordSkill, StaleRecordSkill } from "./values";

export interface RecordSkillBinding {
  source: RecordSkillSource;
  records: Pick<Records, "query" | "get" | "count">;
  assets: Pick<ExtensionAssetsApi, "read">;
  nameOrderBy?: string;
  signal?: AbortSignal;
  isCurrent(): Promise<boolean>;
  include?(row: import("pst-api-contracts/extension-kernel").RecordView, name: string): Promise<boolean>;
}
class DuplicateSkillName extends InvalidRecordSkill {}

/** Read one bounded source page. Invalid rows are skipped without scanning ahead to fill it. */
export const readRecordSkillPage = async (
  binding: RecordSkillBinding,
  input: { limit?: number; after?: string; name?: string },
) => {
  binding.signal?.throwIfAborted();
  if (!(await binding.isCurrent())) throw new StaleRecordSkill("Skill contribution is no longer enabled");
  const page = await binding.records.query({
    kind: binding.source.kind,
    limit: pageLimit(input),
    after: input.after,
    ...(input.name !== undefined && { where: { name: input.name }, orderBy: binding.nameOrderBy ?? "id" }),
  });
  const items: Skill[] = [],
    diagnostics: ExtensionDiagnostic[] = [];
  for (const row of page.rows) {
    try {
      const value = parseRecordSkill(row.value);
      const unique = async () => {
        if ((await binding.records.count({ kind: binding.source.kind, where: { name: value.name } })) !== 1)
          throw new DuplicateSkillName(`Skill name is not unique: ${value.name.slice(0, 120)}`);
      };
      await unique();
      if (binding.include && !(await binding.include(row, value.name))) continue;
      const skill = await readRecordSkill({ ...binding, row });
      await unique();
      items.push(skill);
    } catch (error) {
      if (!(error instanceof InvalidRecordSkill) && !(error instanceof AssetIntegrityError)) throw error;
      diagnostics.push({
        code: error instanceof DuplicateSkillName ? "duplicate_skill_name" : "invalid_skill_record",
        severity: "warning",
        extensionId: binding.source.ownerId,
        message: `Skill record ${row.id.slice(0, 120)}: ${error.message}`,
        metadata: { contributionId: binding.source.contributionId, recordId: row.id.slice(0, 256) },
      });
    }
  }
  if (!(await binding.isCurrent())) throw new StaleRecordSkill("Skill contribution is no longer enabled");
  binding.signal?.throwIfAborted();
  return { items, nextCursor: page.next, diagnostics, readIds: page.rows.map((row) => row.id) };
};
