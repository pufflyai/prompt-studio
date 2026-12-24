import type { ExtensionKeybindingRecord, ExtensionMenuContribution, WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import type { ContributionKind, ContributionRef, WhenExpression } from "@pstdio/sdk/extensions";
import { navigationChangeProvider, resourceChangeProviders } from "../../resource-change-providers";
import { toCommandPaletteContributions } from "../../runtime/command-palette-contributions";
import { serializeWhenExpression } from "../../runtime/normalize/references";
import { toSettingDefinitionRecord } from "../../runtime/normalize/settings";
import {
  hasAbsentOptionalNavigationOwner,
  hasAbsentOptionalNavigationView,
} from "../../runtime/optional-navigation-reference";
import type { ExtensionRuntime } from "../../types/runtime";
import {
  commandRef,
  normalizedRef,
  normalizeTarget,
  refreshEventIds,
} from "./workbench-extension-metadata-normalizers";
import { toPageRecords, toPlacementRecords } from "./workbench-extension-placement-metadata";
import {
  type ResolveWorkbenchExtensionWebview,
  type ResolveWorkbenchExtensionWebviewInput,
  toViewRecord,
} from "./workbench-extension-view-metadata";

export type { ResolveWorkbenchExtensionWebview, ResolveWorkbenchExtensionWebviewInput };

type MetadataWhen = WorkbenchExtensionMetadata["navigationItems"][number]["when"];

export interface CreateWorkbenchExtensionMetadataInput {
  runtime: ExtensionRuntime;
  resolveWebview?: ResolveWorkbenchExtensionWebview;
}

const compact = <T>(items: Array<T | null>) => items.filter((item): item is T => item !== null);

const toExtensionRecord = (extension: ExtensionRuntime["extensions"][number]) => ({
  id: extension.id,
  name: extension.name,
  displayName: extension.displayName,
  version: extension.version,
  description: extension.description,
  sourcePath: extension.sourcePath,
});

const toCommandRecord = (command: ExtensionRuntime["commands"][number]) => ({
  id: command.id,
  localId: command.localId,
  extensionId: command.extensionId,
  title: command.title,
  description: command.description,
  cliPath: command.cli?.pathKey,
  cliAliases: command.cli?.deprecatedPaths?.map((alias) => alias.join(" ")),
  examples: command.cli?.examples,
  automation: command.automation,
  mutating: command.mutating || undefined,
  readOnly: command.readOnly,
  copyResultToClipboard: command.copyResultToClipboard,
  resourceMutation: command.resourceMutation,
  confirmation: command.confirmation,
  requiresOwnerConfirmation: command.requiresOwnerConfirmation,
  params: command.params as WorkbenchExtensionMetadata["commands"][number]["params"],
});

const toMenuContributions = (runtime: ExtensionRuntime): ExtensionMenuContribution[] => {
  // Retain the command-local index for persisted IDs, while JSX controls the visible order.
  const bindings = runtime.commands.flatMap((command) =>
    (runtime.actionBindings[command.id] ?? []).map((menu, index) => ({ command, menu, index })),
  );
  const groups = new Map<string, typeof bindings>();
  for (const binding of bindings) {
    const id = binding.command.extensionId;
    const group = groups.get(id);
    if (group) group.push(binding);
    else groups.set(id, [binding]);
  }
  return [...groups.values()].flatMap((group) =>
    group
      .sort((a, b) => (a.menu.surfaceIndex ?? -1) - (b.menu.surfaceIndex ?? -1))
      .map(({ command, menu, index }) => ({
        ...(menu.layout && { layout: menu.layout }),
        id: `${command.id}.menu.${index}`,
        extensionId: command.extensionId,
        commandId: command.id,
        slotId: menu.slot.id,
        label: menu.label ?? command.title,
        group: menu.group,
        placement: menu.placement,
        icon: menu.icon,
        presentation: menu.presentation,
        params: menu.params as Record<string, unknown> | undefined,
        when: serializeWhenExpression(menu.when, command.extensionId) as ExtensionMenuContribution["when"],
        disabledWhen: serializeWhenExpression(
          menu.disabledWhen,
          command.extensionId,
        ) as ExtensionMenuContribution["disabledWhen"],
        disabledReason: menu.disabledReason,
      })),
  );
};

const normalizeWhen = (when: WhenExpression | undefined, extensionId: string): MetadataWhen => {
  if (!when) return undefined;
  const normalizeRefs = <Kind extends ContributionKind>(
    value: ContributionRef<Kind> | readonly ContributionRef<Kind>[] | undefined,
  ) => {
    if (!value) return undefined;
    return Array.isArray(value)
      ? value.map((ref) => normalizedRef(ref, extensionId))
      : normalizedRef(value as ContributionRef<Kind>, extensionId);
  };
  return {
    ...when,
    mode: normalizeRefs(when.mode),
    view: normalizeRefs(when.view),
    resourceType: when.resourceType?.map((ref) => normalizedRef(ref, extensionId)),
  } as MetadataWhen;
};

export const toKeybindingRecord = (binding: ExtensionRuntime["keybindings"][number]): ExtensionKeybindingRecord => {
  const overrides: ExtensionKeybindingRecord["platformOverrides"] = {};
  if (binding.contribution.mac) overrides.mac = binding.contribution.mac;
  if (binding.contribution.linux) overrides.linux = binding.contribution.linux;
  if (binding.contribution.win) overrides.win = binding.contribution.win;
  return {
    id: binding.id,
    extensionId: binding.extensionId,
    action: normalizeTarget(binding.action, binding.extensionId) as ExtensionKeybindingRecord["action"],
    key: binding.contribution.key,
    layer: binding.contribution.layer,
    targetScope: binding.contribution.targetScope,
    sticky: binding.contribution.sticky,
    allowInInputs: binding.contribution.allowInInputs,
    canonicalChord: binding.canonicalChord,
    parsed: binding.parsed,
    platformOverrides: Object.keys(overrides).length > 0 ? overrides : undefined,
    when: serializeWhenExpression(binding.when, binding.extensionId) as ExtensionKeybindingRecord["when"],
  };
};

const toCommandPaletteResource = (provider: ExtensionRuntime["commandPaletteResources"][number]) => {
  const queryHandlerId = (provider.contribution as typeof provider.contribution & { queryHandlerId?: string })
    .queryHandlerId;
  if (!queryHandlerId) return null;
  return {
    id: provider.id,
    extensionId: provider.extensionId,
    title: provider.contribution.title,
    resourceKind: provider.contribution.resourceKind?.id,
    resourceKindExtensionId: provider.contribution.resourceKind?.extensionId,
    queryHandlerId,
    refreshEventIds: refreshEventIds(provider.contribution.refreshEvents, provider.extensionId),
  };
};

export const createWorkbenchExtensionMetadata = (
  input: CreateWorkbenchExtensionMetadataInput,
): WorkbenchExtensionMetadata => ({
  extensions: input.runtime.extensions.map(toExtensionRecord),
  boardLanes: input.runtime.boardLanes,
  resourcePresentations: input.runtime.resourcePresentations ?? [],
  projectSetups: input.runtime.extensions.flatMap((extension) => {
    const setup = extension.definition.projectSetup;
    const registeredView =
      setup && input.runtime.views.some((view) => view.extensionId === extension.id && view.localId === setup.view.id);
    return registeredView
      ? [
          {
            extensionId: extension.id,
            view: normalizedRef(setup.view, extension.id),
            hiddenSetting: setup.hiddenSetting,
          },
        ]
      : [];
  }),
  commands: input.runtime.commands.map(toCommandRecord),
  workspaceTypes: input.runtime.workspaceTypes.map(({ id, extensionId, provider }) => ({
    id,
    localId: provider.id,
    extensionId,
    label: provider.label,
    icon: provider.icon,
  })),
  menuContributions: toMenuContributions(input.runtime),
  commandPaletteContributions: toCommandPaletteContributions(input.runtime.commands).map((contribution) => ({
    ...contribution,
    when: serializeWhenExpression(
      input.runtime.commands.find((command) => command.id === contribution.commandId)?.palette[0]?.when,
      contribution.extensionId,
    ) as typeof contribution.when,
  })),
  modes: input.runtime.modes.map((mode) => ({
    id: mode.id,
    localId: mode.localId,
    extensionId: mode.extensionId,
    label: mode.contribution.label,
    icon: mode.contribution.icon,
    regions: [...mode.contribution.regions],
    regionSettings: mode.contribution.regionSettings,
    floatingPanels: mode.contribution.floatingPanels,
    canFullscreen: mode.contribution.canFullscreen,
    defaultTheme: mode.contribution.defaultTheme
      ? normalizedRef(mode.contribution.defaultTheme, mode.extensionId)
      : undefined,
    chrome: mode.contribution.chrome
      ? Object.fromEntries(
          Object.entries(mode.contribution.chrome).map(([region, view]) => [
            region,
            view === false ? false : normalizedRef(view, mode.extensionId),
          ]),
        )
      : undefined,
  })),
  pages: toPageRecords(input.runtime),
  views: compact(input.runtime.views.map((view) => toViewRecord(input, view))),
  viewMenus: input.runtime.viewMenus.map((menu) => ({
    id: menu.id,
    extensionId: menu.extensionId,
    owner: normalizedRef(menu.contribution.owner, menu.extensionId),
    view: normalizedRef(menu.contribution.view, menu.extensionId),
    side: menu.contribution.side,
    group: menu.contribution.group,
    placement: menu.contribution.placement,
    hostTreeHeader: menu.contribution.hostTreeHeader,
    hostTreeFooter: menu.contribution.hostTreeFooter,
  })),
  placements: toPlacementRecords(input.runtime),
  resourceChangeProviders: resourceChangeProviders(input.runtime).map(({ extensionId, type, refreshEvents }) => ({
    extensionId,
    type,
    refreshEvents,
  })),
  resourceKinds: input.runtime.resourceKinds.map((record) => ({
    activity: record.contribution.activity,
    activityHandoff: Boolean(record.contribution.activityContext),
    id: record.id,
    localId: record.localId,
    extensionId: record.extensionId,
    label: record.contribution.label,
    icon: record.contribution.icon,
    resolveCommand: record.resolveCommandId,
    resolveManyCommand: record.resolveManyCommandId,
    relatedOpeningsCommand: record.relatedOpeningsCommandId,
    paths: record.paths,
    menuSlots: Object.entries(record.contribution.menuSlots ?? {}).map(([id, slot]) => ({
      id,
      placement: slot.placement,
      label: slot.label,
      access: slot.external ? ("public" as const) : ("owner" as const),
      order: slot.order,
    })),
  })),
  resourceHierarchyProviders: input.runtime.resourceHierarchyProviders.map((record) => ({
    id: record.id,
    extensionId: record.extensionId,
    resourceKind: normalizedRef(record.provider.resourceKind, record.extensionId),
  })),
  navigationItems: input.runtime.navigationItems.map((item) => {
    const activity = navigationChangeProvider(input.runtime, item.id);
    return {
      id: item.id,
      extensionId: item.extensionId,
      owner: normalizedRef(item.contribution.owner, item.extensionId),
      slot: item.contribution.slot ?? "content",
      label: item.contribution.label,
      icon: item.contribution.icon,
      group: item.contribution.group,
      when: normalizeWhen(item.contribution.when, item.extensionId),
      action: normalizeTarget(item.contribution.action, item.extensionId),
      activityRefreshEvents: activity?.refreshEvents,
      activityRefreshFields: activity?.refreshFields,
    };
  }),
  navigationTrees: input.runtime.navigationTrees
    .filter(
      (tree) =>
        !hasAbsentOptionalNavigationOwner(tree, input.runtime.extensions) &&
        !hasAbsentOptionalNavigationView(tree, input.runtime.extensions),
    )
    .map((tree) => ({
      id: tree.id,
      extensionId: tree.extensionId,
      owner: normalizedRef(tree.contribution.owner, tree.extensionId),
      slot: tree.contribution.slot ?? "content",
      view: normalizedRef(tree.contribution.view, tree.extensionId),
      ...(tree.contribution.resourceScope ? { resourceScope: tree.contribution.resourceScope } : {}),
    })),
  statusBarItems: input.runtime.statusBarItems.map((item) => ({
    id: item.id,
    extensionId: item.extensionId,
    view: item.contribution.view ? normalizedRef(item.contribution.view, item.extensionId) : undefined,
    label: item.contribution.label,
    icon: item.contribution.icon,
    popover: item.contribution.popover ? normalizedRef(item.contribution.popover, item.extensionId) : undefined,
    activityRefreshEvents: navigationChangeProvider(input.runtime, item.id)?.refreshEvents,
    activityRefreshFields: navigationChangeProvider(input.runtime, item.id)?.refreshFields,
    slot: item.contribution.slot,
    order: item.contribution.order,
    when: normalizeWhen(item.contribution.when, item.extensionId),
  })),
  activityItems: input.runtime.activityItems.map((item) => ({
    id: item.id,
    extensionId: item.extensionId,
    title: item.contribution.title,
    icon: item.contribution.icon,
    modes: item.contribution.modes.map((mode) => normalizedRef(mode, item.extensionId)),
    placement: item.contribution.placement,
    command: commandRef(item.contribution.command, item.extensionId),
    params: item.contribution.params as Record<string, unknown> | undefined,
  })),
  settingsSections: input.runtime.settingsSections.map((section) => ({
    id: section.id,
    localId: section.localId,
    extensionId: section.extensionId,
    title: section.contribution.title,
    order: section.contribution.order,
    submenuIcon: section.contribution.submenuIcon,
  })),
  settingsPanels: input.runtime.settingsPanels.map((panel) => ({
    id: panel.id,
    localId: panel.localId,
    extensionId: panel.extensionId,
    view: normalizedRef(panel.contribution.view, panel.extensionId),
    slot: panel.contribution.slot,
    settingKeys: Array.isArray(panel.contribution.settingKeys)
      ? panel.contribution.settingKeys.filter((key) => typeof key === "string")
      : undefined,
    section: panel.contribution.section ? normalizedRef(panel.contribution.section, panel.extensionId) : undefined,
  })),
  commandPaletteResources: compact(input.runtime.commandPaletteResources.map(toCommandPaletteResource)),
  keybindings: input.runtime.keybindings.map(toKeybindingRecord),
  settingsDefinitions: input.runtime.settings.map(toSettingDefinitionRecord),
  connections: input.runtime.connections.map((record) => ({
    id: record.id,
    localId: record.localId,
    extensionId: record.extensionId,
    label: record.contribution.label,
    authType: record.contribution.auth.type,
    ...(record.contribution.transport === "http" &&
      record.contribution.auth.type === "oauth" && { setupUrl: providerSetupUrl(record.contribution.auth) }),
    ...(record.contribution.transport === "http" &&
      record.contribution.auth.type !== "oauth" &&
      "baseUrl" in record.contribution && { baseUrl: record.contribution.baseUrl }),
    supportsCheck:
      record.contribution.auth.type !== "oauth" &&
      record.contribution.transport === "http" &&
      Boolean(record.contribution.check),
    ...(record.contribution.scope ? { scope: record.contribution.scope } : {}),
  })),
  diagnostics: [...input.runtime.diagnostics],
});

const providerSetupUrl = (auth: { setupUrl?: string; authorizationEndpoint: string }) => {
  if (!auth.setupUrl) return;
  const url = URL.parse(auth.setupUrl);
  if (
    url?.protocol === "https:" &&
    !url.username &&
    !url.password &&
    url.origin === URL.parse(auth.authorizationEndpoint)?.origin
  )
    return url.href;
};
