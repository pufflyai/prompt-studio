import {
  type ResourceContextAction,
  type TreeListActionMenuItem,
  type TreeListGroup,
  type TreeListSection,
  useTreeListOrderStore,
} from "@pstdio/ui";
import { useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { TreeGroupScope } from "../../model/registries/renderers/tree-renderer-types";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { activeTreeGroupLayout } from "./tree-group-scope";

interface GroupDraft {
  storageKey: string;
  group: TreeListGroup;
  isNew: boolean;
}

export const useTreeViewGroups = (
  storageKey: string,
  sections: TreeListSection[],
  nodeOrderBySection: Record<string, string[]>,
  enabled: boolean,
  groupScope?: TreeGroupScope,
) => {
  const { t: translate } = useWorkbenchTranslation();
  const savedGroups = useTreeListOrderStore(storageKey, (state) => state.groups);
  const addGroup = useTreeListOrderStore(storageKey, (state) => state.addGroup);
  const renameGroup = useTreeListOrderStore(storageKey, (state) => state.renameGroup);
  const removeGroup = useTreeListOrderStore(storageKey, (state) => state.removeGroup);
  const [draft, setDraft] = useState<GroupDraft | null>(null);
  const currentDraft =
    draft?.storageKey === storageKey && (!groupScope || draft.group.moveScope === groupScope.active) ? draft : null;
  const { groups, nodeOrderBySection: activeNodeOrder } = activeTreeGroupLayout(
    sections,
    savedGroups,
    nodeOrderBySection,
    groupScope,
  );
  if (currentDraft?.isNew) groups.push(currentDraft.group);

  const startGroup = () => {
    setDraft({
      storageKey,
      group: {
        id: `tree-list-group:${crypto.randomUUID()}`,
        label: translate("newGroup"),
        moveScope: groupScope?.active ?? sections[0]?.moveScope,
      },
      isNew: true,
    });
  };
  const newGroupAction: ResourceContextAction = {
    key: "tree-group:new",
    label: translate("newGroup"),
    icon: <WorkbenchIcon name="folder-plus" size={14} />,
    closeOnSelect: true,
    onClick: startGroup,
  };

  const withGroupControls = (
    orderedSections: TreeListSection[],
    orderForCurrentLevel: (sectionIds: string[]) => string[],
  ) =>
    orderedSections.map((section) => {
      const group = groups.find((group) => group.id === section.id);
      if (!group) {
        if (!savedGroups.some(({ id }) => id === section.id)) return section;
        // Only the owning level can edit the group. A nested level may see only some of its entries.
        return {
          ...section,
          canReorder: false,
          nodes: section.nodes.map((node) => ({ ...node, canReorder: false })),
        };
      }
      const menuItems: TreeListActionMenuItem[] = [
        {
          id: "tree-group:rename",
          label: translate("renameGroup"),
          icon: <WorkbenchIcon name="pencil" size={14} />,
          onAction: () => setDraft({ storageKey, group, isNew: false }),
        },
        {
          id: "tree-group:remove",
          label: translate("removeGroup"),
          icon: <WorkbenchIcon name="trash-2" size={14} />,
          onAction: () => removeGroup(group.id),
        },
      ];
      const editing = currentDraft?.group.id === group.id;
      return {
        ...section,
        canReorder: !editing,
        contextMenuItems: menuItems,
        actions: [
          {
            id: "tree-group:actions",
            label: translate("groupActions"),
            icon: <WorkbenchIcon name="ellipsis" size={14} />,
            menuItems,
          },
        ],
        inlineInput: editing
          ? {
              ariaLabel: translate("groupName"),
              placeholder: translate("newGroup"),
              defaultValue: currentDraft.isNew ? "" : group.label,
              onCommit: (label: string) => {
                if (currentDraft.isNew)
                  addGroup({ ...group, label }, orderForCurrentLevel(orderedSections.map((section) => section.id)));
                else renameGroup(group.id, label);
                setDraft(null);
              },
              onCancel: () => setDraft(null),
            }
          : undefined,
      };
    });

  return {
    groups,
    nodeOrderBySection: activeNodeOrder,
    withGroupControls,
    newGroupAction: enabled ? newGroupAction : undefined,
  };
};
