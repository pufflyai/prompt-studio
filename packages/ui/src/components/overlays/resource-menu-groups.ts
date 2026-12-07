import type { ResourceContextAction } from "./resource-context-menu";

export const groupResourceMenuActions = (actions: ResourceContextAction[]) => {
  const groups = new Map<string, { label?: string; selectionMode?: "single"; actions: ResourceContextAction[] }>();
  for (const action of actions) {
    const id = action.group?.id ?? "ungrouped";
    const group = groups.get(id) ?? {
      label: action.group?.label,
      selectionMode: action.group?.selectionMode,
      actions: [],
    };
    if (action.group?.selectionMode === "single") group.selectionMode = "single";
    group.actions.push(action);
    groups.set(id, group);
  }
  return groups;
};
