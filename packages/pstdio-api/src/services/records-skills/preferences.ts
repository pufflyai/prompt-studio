import type { Skill } from "pstdio-api-contracts";
import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import type { RecordsSkillsInput } from "./types";

type PreferenceSkill = Pick<Skill, "id" | "project_id" | "extension_id" | "key">;

const address = (skill: PreferenceSkill) => ({
  scope: "project",
  scopeId: skill.project_id,
  projectId: skill.project_id,
  extensionId: skill.extension_id!,
  // Static keys are arbitrary strings; retain their address and use a disjoint Records namespace.
  key: `${skill.id.startsWith("record-skill:") ? "record-skill" : "skill"}:${skill.key!}`,
});
export const readSkillPreference = async (input: RecordsSkillsInput, skill: PreferenceSkill) => {
  const row = await input.preferences.get(address(skill));
  return row?.value && typeof row.value === "object" && !Array.isArray(row.value) ? row.value : {};
};
export const applySkillPreference = async (input: RecordsSkillsInput, skill: Skill, includeDisabled: boolean) => {
  const preference = await readSkillPreference(input, skill);
  const enabled = typeof preference.enabled === "boolean" ? preference.enabled : true;
  if (!enabled && !includeDisabled) return null;
  return {
    ...skill,
    enabled,
    title: typeof preference.display_name_override === "string" ? preference.display_name_override : skill.title,
    description:
      typeof preference.description_override === "string" ? preference.description_override : skill.description,
  };
};
export const writeSkillPreference = (
  input: RecordsSkillsInput,
  skill: Skill,
  patch: { enabled?: boolean; title?: string; description?: string },
) =>
  input.preferences.withOwnerAdmission(skill.extension_id!, async () => {
    const key = address(skill);
    const previous = await readSkillPreference(input, skill);
    const value: JsonObject = {
      enabled: true,
      display_name_override: null,
      description_override: null,
      metadata_json: {},
      created_at: new Date().toISOString(),
      ...previous,
      ...(patch.enabled !== undefined && { enabled: patch.enabled }),
      ...(patch.title !== undefined && { display_name_override: patch.title }),
      ...(patch.description !== undefined && { description_override: patch.description }),
    };
    await input.preferences.set({ ...key, sync: "team", value });
  });
