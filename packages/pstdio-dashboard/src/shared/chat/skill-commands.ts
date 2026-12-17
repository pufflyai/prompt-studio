import type { SkillDetails } from "pstdio-api-contracts";

type Skill = Pick<SkillDetails, "name" | "description" | "enabled" | "deletedAt"> &
  Partial<Pick<SkillDetails, "files">>;

export const loadSkillCommands = async (
  query: (cursor?: string) => Promise<{ items: Skill[]; nextCursor: string | null }>,
  signal: AbortSignal,
) => {
  const skills: Skill[] = [];
  let cursor: string | undefined;
  do {
    signal.throwIfAborted();
    const page = await query(cursor);
    skills.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return skillCommands(skills);
};

export const skillCommands = (skills: Skill[]) => {
  const seen = new Set(["login", "logout"]);
  return skills.flatMap(({ name, description, enabled, deletedAt, files }) => {
    if (enabled === false || deletedAt || !/^[a-z0-9][a-z0-9_-]*$/.test(name) || seen.has(name)) return [];
    seen.add(name);
    const skillContent = files?.find((file) => file.path === "SKILL.md")?.content;
    return [{ name: `/${name}`, description: description || "Project skill", skillName: name, skillContent }];
  });
};
