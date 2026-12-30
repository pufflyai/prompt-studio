import { defaultCategories, type MemoryCategory } from "../memory-categories";
import type { Translate } from "./shared";

export function categoryLabels(t: Translate, categories: MemoryCategory[]) {
  const labels: Record<string, string> = {
    general: t("agents.memoryGeneral", "General"),
    project: t("agents.memoryProject", "Project facts"),
    preferences: t("agents.memoryPreferences", "Preferences"),
    workflow: t("agents.memoryWorkflow", "Workflow"),
    decisions: t("agents.memoryDecisions", "Decisions"),
  };
  const names = new Set(categories.map((row) => row.name.toLowerCase()));
  // Preserve custom names when they match a translated default in this locale.
  return new Map(
    categories.map((category) => {
      const builtIn = defaultCategories.some((row) => row.id === category.id && row.name === category.name);
      const translated = builtIn ? labels[category.id] : undefined;
      const label = translated && !names.has(translated.toLowerCase()) ? translated : category.name;
      return [category.id, label];
    }),
  );
}
