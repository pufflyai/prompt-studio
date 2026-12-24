import {
  applyTreeListOrder,
  filterVisibleSections,
  listTreeVisibilityItems,
  type ResourceContextAction,
  resolveVisibility,
  type TreeListActionMenuItem,
  type TreeListNode,
  type TreeListSection,
  type TreeVisibilityItem,
  useTreeListOrderStore,
  useTreeListVisibilityStore,
  type VisibilityOverride,
} from "@pstdio/ui";
import type { ReactNode } from "react";
import { workbenchText } from "@/workbench/model/shared/localization";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { TreeGroupScope } from "../../model/registries/renderers/tree-renderer-types";
import { keepSectionsEmptiedByMoves } from "./tree-emptied-sections";
import { mergeLevelSectionOrder } from "./tree-group-scope";
import { withoutPinnedOnlyRows } from "./tree-pinned-only";
import { useTreeViewGroups } from "./use-tree-view-groups";

interface TreeViewRegions {
  headerSections: TreeListSection[];
  sections: TreeListSection[];
  footerSections: TreeListSection[];
}

export type TreeViewSlot = "header" | "content" | "footer";

interface TreeViewCustomization {
  // Header sections with hidden entries removed — what the pinned header renders.
  visibleHeaderSections: TreeListSection[];
  // Sections with hidden categories removed — what the tree body renders.
  visibleSections: TreeListSection[];
  // Footer sections with hidden entries removed — what the pinned footer renders.
  visibleFooterSections: TreeListSection[];
  // Back-of-tree right-click menu: header rows, body categories, and footer rows that opt in.
  backgroundContextActions: ResourceContextAction[];
  customizationRevision: string;
  visibilityItems: TreeVisibilityItem[];
  resetCustomization: () => void;
  onReorderSections: (slot: TreeViewSlot, nextSectionIds: string[]) => void;
  onMoveSection: (nextSectionIds: string[], sourceSectionId: string, destinationSectionId: string) => void;
  onReorderNodes: (sectionId: string, nextNodeIds: string[]) => void;
}

interface VisibilityToggleIcons {
  visibleIcon: ReactNode;
  hiddenIcon: ReactNode;
  resetIcon?: ReactNode;
}

interface NodeVisibilityActions {
  onToggleNode: (id: string, hiddenByDefault: boolean) => void;
}

interface TreeViewCustomizationOptions {
  pinnedOnlyNodeIds?: ReadonlySet<string>;
  allowGroups?: boolean;
  groupScope?: TreeGroupScope;
  openVisibility?: () => void;
  /** Rows the renderer moves itself. They follow its order, not a local order saved for them. */
  hostMovedNodeIds?: ReadonlySet<string>;
}

// An order saved before a row moved natively, such as a session pinned by dragging, must not hold it in place.
const withoutHostMovedNodes = (order: Record<string, string[]>, hostMoved?: ReadonlySet<string>) =>
  hostMoved?.size
    ? Object.fromEntries(
        Object.entries(order).map(([id, nodeIds]) => [id, nodeIds.filter((nodeId) => !hostMoved.has(nodeId))]),
      )
    : order;

const toStringLabel = (label: ReactNode, fallback: string) => (typeof label === "string" ? label : fallback);

const isCustomizableNode = (node: TreeListNode) => node.canHide === true || node.hiddenByDefault === true;

const visibilityContextIcon = (effective: VisibilityOverride, icons: VisibilityToggleIcons) =>
  effective === "shown" ? icons.hiddenIcon : icons.visibleIcon;

const buildNodeVisibilityContextMenuItem = (
  node: TreeListNode,
  nodeOverrides: Record<string, VisibilityOverride>,
  actions: NodeVisibilityActions,
  icons: VisibilityToggleIcons,
): TreeListActionMenuItem | undefined => {
  if (!isCustomizableNode(node)) return undefined;

  const hiddenByDefault = node.hiddenByDefault === true;
  const effective = resolveVisibility(nodeOverrides[node.id], hiddenByDefault);
  const label = toStringLabel(node.label, node.id);
  const existingItems = node.contextMenuItems ?? [];

  return {
    id: `tree-visibility:${node.id}`,
    label: workbenchText(effective === "shown" ? "hideNamed" : "showNamed", { name: label }),
    icon: visibilityContextIcon(effective, icons),
    ...(existingItems.length > 0 ? { separatorBefore: true } : {}),
    onAction: () => actions.onToggleNode(node.id, hiddenByDefault),
  };
};

// A tree reads its rows again whenever its data changes, and unchanged rows keep their nodes. Keeping their copy with
// the visibility item too lets the list skip rendering them. The item toggles through the latest actions.
const visibilityRows = new WeakMap<
  TreeListNode,
  {
    label: string;
    icon: TreeListActionMenuItem["icon"];
    actions: { current: NodeVisibilityActions };
    row: TreeListNode;
  }
>();

export const addRegionNodeVisibilityContextMenuItems = (
  nodes: TreeListNode[],
  nodeOverrides: Record<string, VisibilityOverride>,
  actions: NodeVisibilityActions,
  icons: VisibilityToggleIcons,
) => {
  let changed = false;
  const next = nodes.map((node) => {
    const latest = { current: actions };
    const item = buildNodeVisibilityContextMenuItem(
      node,
      nodeOverrides,
      { onToggleNode: (id, hiddenByDefault) => latest.current.onToggleNode(id, hiddenByDefault) },
      icons,
    );
    if (!item) return node;

    changed = true;
    const previous = visibilityRows.get(node);
    if (previous && previous.label === item.label && previous.icon === item.icon) {
      previous.actions.current = actions;
      return previous.row;
    }
    const row = { ...node, contextMenuItems: [...(node.contextMenuItems ?? []), item] };
    visibilityRows.set(node, { label: item.label, icon: item.icon, actions: latest, row });
    return row;
  });

  return changed ? next : nodes;
};

const addSectionNodeVisibilityContextMenuItems = (
  sections: TreeListSection[],
  nodeOverrides: Record<string, VisibilityOverride>,
  actions: NodeVisibilityActions,
  icons: VisibilityToggleIcons,
) => {
  let changed = false;
  const next = sections.map((section) => {
    const nodes = addRegionNodeVisibilityContextMenuItems(section.nodes, nodeOverrides, actions, icons);
    if (nodes === section.nodes) return section;
    changed = true;
    return { ...section, nodes };
  });
  return changed ? next : sections;
};

// Wires the generic @pstdio/ui visibility primitives onto a single tree host. Visibility is
// persisted per `storageKey`, so each tree view customizes independently. The menu is built from
// the unfiltered regions so hidden entries stay listed (eye-off) and can be brought back —
// covering header rows, body categories, and footer rows (never individual body items).
export const useTreeViewCustomization = (
  storageKey: string,
  regions: TreeViewRegions,
  icons: VisibilityToggleIcons,
  // Optional rather than defaulted: React Compiler drops its caching around a defaulted object parameter,
  // which rebuilt every section, and every tree row with it, on each render.
  options?: TreeViewCustomizationOptions,
): TreeViewCustomization => {
  const { t: translate } = useWorkbenchTranslation();
  const inputs = useTreeCustomizationInputs(storageKey, regions, options);
  const groups = useTreeViewGroups(
    storageKey,
    inputs.sources.sourceSections,
    inputs.order.nodeOrderBySection,
    options?.allowGroups === true,
    options?.groupScope,
  );
  return customizeTree(inputs, groups, icons, translate, options);
};

// Isolate the temporary arrays and maps so React Compiler can reuse the
// customized sections and their actions when only the active resource changes.
const useTreeCustomizationInputs = (
  storageKey: string,
  regions: TreeViewRegions,
  options?: TreeViewCustomizationOptions,
) => {
  const order = useTreeListOrderStore(storageKey, (state) => state);
  const visibility = useTreeListVisibilityStore(storageKey, (state) => state);
  return { order, visibility, sources: treeSources(regions, options) };
};

const treeSources = (regions: TreeViewRegions, options?: TreeViewCustomizationOptions) => {
  const dropScopes = [
    ...new Set(
      [...regions.headerSections, ...regions.sections, ...regions.footerSections]
        .filter((section) => section.nodes.some((node) => !options?.pinnedOnlyNodeIds?.has(node.id)))
        .map((section) => section.moveScope),
    ),
  ];
  const contentDropSections: TreeListSection[] = dropScopes.map((moveScope) => ({
    id: `tree-list-loose:content:${moveScope ?? "default"}`,
    moveScope,
    nodes: [],
  }));
  const contentSources = options?.allowGroups ? [...regions.sections, ...contentDropSections] : regions.sections;
  const sourceSections = [...regions.headerSections, ...contentSources, ...regions.footerSections];
  return { regions, contentDropSections, contentSources, sourceSections };
};

const customizeTree = (
  inputs: ReturnType<typeof useTreeCustomizationInputs>,
  groupControls: ReturnType<typeof useTreeViewGroups>,
  icons: VisibilityToggleIcons,
  translate: ReturnType<typeof useWorkbenchTranslation>["t"],
  options?: TreeViewCustomizationOptions,
): TreeViewCustomization => {
  const { sources, visibility, order } = inputs;
  const { regions, contentDropSections, contentSources, sourceSections } = sources;
  const { sectionOverrides, nodeOverrides, toggleSection, toggleNode, reset: resetVisibility } = visibility;
  const {
    sectionOrder,
    nodeOrderBySection,
    sectionSlotById,
    setSectionOrder,
    setNodeOrder,
    setSectionSlot,
    reset: resetOrder,
  } = order;
  const { groups, nodeOrderBySection: activeNodeOrder, withGroupControls, newGroupAction } = groupControls;
  const orderForCurrentLevel = (sectionIds: string[]) =>
    options?.groupScope ? mergeLevelSectionOrder(sectionOrder, sectionIds) : sectionIds;
  const visibilityActions = {
    onToggleSection: toggleSection,
    onToggleNode: toggleNode,
    onResetAll: () => {
      resetVisibility();
      resetOrder();
    },
  };

  const defaultSlotBySectionId = new Map([
    ...regions.headerSections.map((section) => [section.id, "header" as const] as const),
    ...contentSources.map((section) => [section.id, "content" as const] as const),
    ...regions.footerSections.map((section) => [section.id, "footer" as const] as const),
  ]);
  const orderedSectionsBySlot: Record<TreeViewSlot, TreeListSection[]> = { header: [], content: [], footer: [] };
  const orderedAllSections = withGroupControls(
    applyTreeListOrder(
      sourceSections,
      sectionOrder,
      withoutHostMovedNodes(activeNodeOrder, options?.hostMovedNodeIds),
      groups,
    ),
    orderForCurrentLevel,
  );
  for (const section of orderedAllSections) {
    const slot = sectionSlotById[section.id] ?? defaultSlotBySectionId.get(section.id) ?? "content";
    orderedSectionsBySlot[slot].push(section);
  }
  const orderedHeaderSections = orderedSectionsBySlot.header;
  const orderedSections = withoutPinnedOnlyRows(orderedSectionsBySlot.content, options?.pinnedOnlyNodeIds ?? new Set());
  const orderedFooterSections = orderedSectionsBySlot.footer;

  const headerSections = addSectionNodeVisibilityContextMenuItems(
    orderedHeaderSections,
    nodeOverrides,
    visibilityActions,
    icons,
  );
  const contentSections = addSectionNodeVisibilityContextMenuItems(
    orderedSections,
    nodeOverrides,
    visibilityActions,
    icons,
  );
  const footerSections = addSectionNodeVisibilityContextMenuItems(
    orderedFooterSections,
    nodeOverrides,
    visibilityActions,
    icons,
  );
  const visibleIn = (sections: TreeListSection[]) =>
    keepSectionsEmptiedByMoves(
      sourceSections,
      sections,
      filterVisibleSections(sections, sectionOverrides, nodeOverrides),
      sectionOverrides,
      options?.pinnedOnlyNodeIds,
    );
  const visibleHeaderSections = visibleIn(headerSections);
  const visibleSections = visibleIn(contentSections);
  if (options?.allowGroups && visibleSections.length === 0) visibleSections.push(...contentDropSections);
  const visibleFooterSections = visibleIn(footerSections);
  const visibilityItems = listTreeVisibilityItems(
    { headerSections: orderedHeaderSections, sections: orderedSections, footerSections: orderedFooterSections },
    sectionOverrides,
    nodeOverrides,
    visibilityActions,
  ).flat();
  const backgroundContextActions: ResourceContextAction[] = newGroupAction ? [newGroupAction] : [];
  if (visibilityItems.length > 0 && options?.openVisibility)
    backgroundContextActions.push({
      key: "tree-visibility",
      label: translate("toggleItems"),
      icon: icons.visibleIcon,
      onClick: options.openVisibility,
    });

  const customizationRevision = JSON.stringify({
    header: orderedHeaderSections.map((section) => [
      section.id,
      toStringLabel(section.label, section.id),
      section.nodes.map((node) => [node.id, toStringLabel(node.label, node.id)]),
    ]),
    main: orderedSections.map((section) => [
      section.id,
      toStringLabel(section.label, section.id),
      section.nodes.map((node) => [node.id, toStringLabel(node.label, node.id)]),
    ]),
    footer: orderedFooterSections.map((section) => [
      section.id,
      toStringLabel(section.label, section.id),
      section.nodes.map((node) => [node.id, toStringLabel(node.label, node.id)]),
    ]),
    sectionOverrides,
    nodeOverrides,
    sectionOrder,
    nodeOrderBySection,
    sectionSlotById,
    groupScope: options?.groupScope?.active,
    groups,
  });

  return {
    visibleHeaderSections,
    visibleSections,
    visibleFooterSections,
    backgroundContextActions,
    customizationRevision,
    visibilityItems,
    resetCustomization: visibilityActions.onResetAll,
    onReorderSections: (slot, nextSectionIds) => {
      const idsBySlot: Record<TreeViewSlot, string[]> = {
        header: orderedHeaderSections.map((section) => section.id),
        content: orderedSections.map((section) => section.id),
        footer: orderedFooterSections.map((section) => section.id),
      };
      idsBySlot[slot] = nextSectionIds;
      setSectionOrder(orderForCurrentLevel([...idsBySlot.header, ...idsBySlot.content, ...idsBySlot.footer]));
    },
    onMoveSection: (nextSectionIds, sourceSectionId, destinationSectionId) => {
      const destinationSlot =
        sectionSlotById[destinationSectionId] ?? defaultSlotBySectionId.get(destinationSectionId) ?? "content";
      setSectionSlot(sourceSectionId, destinationSlot);
      setSectionOrder(orderForCurrentLevel(nextSectionIds));
    },
    onReorderNodes: setNodeOrder,
  };
};
