import type { SkillDetails } from "pstdio-api-contracts";

export const skillCommands = (skills: Pick<SkillDetails, "name" | "description" | "enabled" | "deletedAt">[]) => {
  const seen = new Set(["login", "logout"]);
  return skills.flatMap(({ name, description, enabled, deletedAt }) => {
    if (enabled === false || deletedAt || !/^[a-z0-9][a-z0-9_-]*$/.test(name) || seen.has(name)) return [];
    seen.add(name);
    return [{ name: `/${name}`, description: description || "Project skill", insertText: `Use the ${name} skill` }];
  });
};
