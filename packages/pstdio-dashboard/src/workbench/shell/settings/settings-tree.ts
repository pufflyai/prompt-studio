import { resourceKey } from "@pstdio/sdk/extensions";
import type {
  CollectionSettingsPanel,
  RegisteredSettingsPanel,
  SettingsAction,
  SettingsRegistry,
  TreeAction,
  TreeNode,
  TreeViewSection,
} from "../../model";
import { settleReadBatch } from "../../model/registries/views/settle-read-batch";
import type { SettingsHostFields } from "./settings-page-context";
import {
  isSettingsScopeVisible,
  settingsItemResource,
  settingsPanelResource,
  WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
} from "./settings-resources";
export const FALLBACK_SECTION_ID = "settings";
const toTreeActions = (actions: SettingsAction[] | undefined): TreeAction[] | undefined =>
  actions?.map((action) => ({ id: action.id, label: action.label, icon: action.icon, run: action.run }));
const collectionItemNode = (panel: CollectionSettingsPanel, item: unknown): TreeNode => {
  const id = panel.itemId(item);
  const label = panel.itemLabel(item);
  const icon = panel.itemIcon?.(item) ?? panel.icon;
  const resource = settingsItemResource(panel.id, { id, label, icon });
  return {
    id: resourceKey(resource),
    label,
    icon,
    resource,
    target: {
      kind: "command",
      commandId: WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
      args: { panelId: panel.id, itemId: id },
    },
  };
};
const orderGroupKeys = (keys: string[], order: string[] | undefined) => {
  const indexOf = (key: string) => {
    const index = order?.indexOf(key) ?? -1;
    return index === -1 ? Number.POSITIVE_INFINITY : index;
  };
  return [...keys].sort((left, right) => indexOf(left) - indexOf(right));
};
const collectionChildren = async (panel: CollectionSettingsPanel): Promise<TreeNode[]> => {
  let items: unknown[];
  try {
    items = await panel.items();
  } catch {
    items = [];
  }
  if (!panel.groupBy) return items.map((item) => collectionItemNode(panel, item));
  const groupBy = panel.groupBy;
  const byKey = new Map<string, unknown[]>();
  for (const item of items) {
    const key = groupBy.key(item);
    const list = byKey.get(key) ?? [];
    list.push(item);
    byKey.set(key, list);
  }
  return orderGroupKeys([...byKey.keys()], groupBy.order).map((key) => ({
    id: `${panel.id}:group:${key}`,
    label: groupBy.label(key),
    icon: groupBy.icon?.(key),
    collapsible: true,
    children: (byKey.get(key) ?? []).map((item) => collectionItemNode(panel, item)),
  }));
};
const panelToNode = (panel: RegisteredSettingsPanel): TreeNode => {
  if (panel.kind === "collection") {
    return {
      id: `settings-collection:${panel.id}`,
      label: panel.title,
      icon: panel.icon,
      collapsible: true,
      actions: toTreeActions(panel.actions),
      children: [],
    };
  }
  const resource = settingsPanelResource(panel);
  return {
    id: resourceKey(resource),
    label: panel.title,
    icon: panel.icon,
    resource,
    target: {
      kind: "command",
      commandId: WORKBENCH_SETTINGS_OPEN_COMMAND_ID,
      args: { panelId: panel.id },
    },
  };
};
const extensionOwner = (panel: RegisteredSettingsPanel) =>
  panel.kind === "view" && panel.section === "extensions" ? panel.extension : undefined;

const sectionNodes = (panels: RegisteredSettingsPanel[], renderIcon: SettingsHostFields["renderExtensionIcon"]) => {
  const groups = new Map<string, TreeNode>();
  const submenus = new Map<string, TreeNode[]>();
  const nodes: TreeNode[] = [];
  for (const panel of panels) {
    const node = panelToNode(panel);
    if (panel.kind === "view" && panel.submenu) {
      const { id, title, icon } = panel.submenu;
      let children = submenus.get(id);
      if (!children) {
        children = [];
        submenus.set(id, children);
        nodes.push({
          id: `settings-submenu:${panel.section}:${id}`,
          label: title,
          icon,
          iconElement: panel.extension && renderIcon?.(panel.extension.id, "xs"),
          collapsible: true,
          children,
        });
      }
      children.push(node);
      continue;
    }
    const owner = extensionOwner(panel);
    if (!owner) {
      nodes.push(node);
      continue;
    }
    const { id, title } = owner;
    let group = groups.get(id);
    if (!group) {
      group = {
        id: `settings-extension:${id}`,
        label: title,
        icon: "blocks",
        iconElement: renderIcon?.(id, "xs"),
        collapsible: true,
        children: [],
      };
      groups.set(id, group);
      nodes.push(group);
    }
    group.children?.push(node);
  }
  for (const group of groups.values()) {
    if (group.children?.length === 1) {
      const [only] = group.children;
      nodes[nodes.indexOf(group)] = { ...only, label: group.label, iconElement: group.iconElement };
    }
  }
  return nodes;
};
export interface BuildSettingsTreeInput extends Pick<SettingsHostFields, "renderExtensionIcon"> {
  settings: SettingsRegistry;
  hasProjectScope: boolean;
  matchesWhen(expression?: string): boolean;
  signal?: AbortSignal;
  onProgress?(sections: TreeViewSection[]): void;
}
const visiblePanels = ({ settings, hasProjectScope, matchesWhen }: BuildSettingsTreeInput) =>
  settings
    .listPanels()
    .filter(
      (panel) =>
        !panel.parentPanelId && isSettingsScopeVisible(panel.scope, hasProjectScope) && matchesWhen(panel.when),
    );

export const singlePanelExtension = (panel: RegisteredSettingsPanel, input: BuildSettingsTreeInput) => {
  const owner = extensionOwner(panel);
  if (!owner) return undefined;
  const grouped = visiblePanels(input).some((other) => other.id !== panel.id && extensionOwner(other)?.id === owner.id);
  return grouped ? undefined : owner;
};

// Derives the settings navigation tree from the registry: one section per registered
// section (headerless when titleless), schema/custom panels as leaves, and collection
// panels expanded into per-item nodes (optionally grouped). Scope gates project entries.
export const buildSettingsTreeBody = async (input: BuildSettingsTreeInput): Promise<TreeViewSection[]> => {
  const { settings, hasProjectScope, signal, onProgress } = input;
  signal?.throwIfAborted();
  const sections = settings.listSections();
  const sectionsById = new Map(sections.map((section) => [section.id, section]));
  const panels = visiblePanels(input);
  const bySection = new Map<string, RegisteredSettingsPanel[]>();
  for (const panel of panels) {
    const sectionId = panel.section && sectionsById.has(panel.section) ? panel.section : FALLBACK_SECTION_ID;
    const list = bySection.get(sectionId) ?? [];
    list.push(panel);
    bySection.set(sectionId, list);
  }
  const renderOrder = sections.map((section) => section.id);
  if (bySection.has(FALLBACK_SECTION_ID) && !sectionsById.has(FALLBACK_SECTION_ID)) {
    renderOrder.push(FALLBACK_SECTION_ID);
  }
  let result: TreeViewSection[] = [];
  const collections: CollectionSettingsPanel[] = [];
  for (const sectionId of renderOrder) {
    const section = sectionsById.get(sectionId);
    // Sections are containers — only hide one that is *explicitly* project-scoped.
    // No-scope sections fall through and are dropped below if they have no content.
    if (section?.scope === "project" && !hasProjectScope) continue;
    const sectionPanels = bySection.get(sectionId) ?? [];
    const actions = toTreeActions(section?.actions);
    if (sectionPanels.length === 0 && !actions) continue;
    const nodes = sectionNodes(sectionPanels, input.renderExtensionIcon);
    for (const panel of sectionPanels) if (panel.kind === "collection") collections.push(panel);
    result.push({
      id: sectionId,
      label: section?.title,
      actions,
      nodes,
      collapsible: false,
    });
  }
  onProgress?.(result);
  await settleReadBatch(
    collections.map((panel) => async (signal) => {
      const children = await collectionChildren(panel);
      signal.throwIfAborted();
      result = result.map((section) => ({
        ...section,
        nodes: section.nodes.map((node) =>
          node.id === `settings-collection:${panel.id}` ? { ...node, children } : node,
        ),
      }));
      onProgress?.(result);
    }),
    signal,
  );
  return result;
};
