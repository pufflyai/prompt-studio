import { hydrateAvailableExtensionSkill, hydrateExtensionSkill } from "../skill-catalog";
import { reportSkillPage } from "./diagnostics";
import { readRecordSkillPage } from "./page";
import { applySkillPreference, readSkillPreference } from "./preferences";
import { recordSkillId, recordSkillKey } from "./read";
import { currentSkillSource } from "./sources";
import type { RecordsSkillsInput, SkillContext, SkillUnit } from "./types";
import { projectSkillOwner, StaleRecordSkill } from "./values";

// A package reserves its skill name while enabled, even if its files are
// temporarily missing. Do not fetch a shadowed project skill's assets.
const shadowsProjectSkill = async (
  input: RecordsSkillsInput,
  context: SkillContext,
  name: string,
  includeDisabled: boolean,
) => {
  for (const candidate of context.packageSkills.get(name) ?? []) {
    if (includeDisabled || (await readSkillPreference(input, candidate)).enabled !== false) return true;
  }
  return false;
};

export const readSkillUnit = async (
  input: RecordsSkillsInput,
  context: SkillContext,
  unit: SkillUnit,
  signal: AbortSignal,
  options: { limit: number; after?: string; name?: string; includeDisabled?: boolean },
) => {
  const current = () => currentSkillSource(input, context, unit, signal);
  if (!(await current())) throw new StaleRecordSkill("Skill contribution is no longer enabled");
  if (unit.type === "static") {
    if (options.name !== undefined && options.name !== unit.skill.name)
      return { items: [], nextCursor: null, inspected: 1 };
    const preferred = await applySkillPreference(input, { ...unit.skill, files: [] }, options.includeDisabled === true);
    const hydrate = options.name === undefined ? hydrateAvailableExtensionSkill : hydrateExtensionSkill;
    const hydrated = preferred && hydrate({ ...unit.skill, ...preferred });
    if (!(await current())) throw new StaleRecordSkill("Skill contribution changed while reading");
    if (!hydrated) return { items: [], nextCursor: null, inspected: 1 };
    const { source_path: _sourcePath, ...skill } = hydrated;
    return { items: [skill], nextCursor: null, inspected: 1 };
  }
  const owner = { projectId: context.projectId, ownerId: unit.source.ownerId, signal };
  const page = await readRecordSkillPage(
    {
      source: unit.source,
      records: input.records.forOwner(owner),
      assets: input.records.forAssets(owner),
      signal,
      isCurrent: current,
      include: async (row, name) => {
        if (
          unit.source.ownerId === projectSkillOwner &&
          unit.kind === "skill" &&
          (await shadowsProjectSkill(input, context, name, options.includeDisabled === true))
        )
          return false;
        return (
          options.includeDisabled === true ||
          (
            await readSkillPreference(input, {
              id: recordSkillId(unit.source, row.id),
              project_id: context.projectId,
              extension_id: unit.source.ownerId,
              key: recordSkillKey(unit.source.contributionId, row.id),
            })
          ).enabled !== false
        );
      },
    },
    { limit: options.limit, after: options.after, name: options.name },
  );
  const items = (
    await Promise.all(page.items.map((skill) => applySkillPreference(input, skill, options.includeDisabled === true)))
  ).filter((skill) => skill !== null);
  if (!(await current())) throw new StaleRecordSkill("Skill contribution changed while reading");
  reportSkillPage(input, context, unit, page);
  return { items, nextCursor: page.nextCursor, inspected: page.readIds.length };
};
