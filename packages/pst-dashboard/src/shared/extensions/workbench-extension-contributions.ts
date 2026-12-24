import { editorSlots, workbenchResourceKindDefinitions } from "@pstdio/sdk/extensions";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { createRuntimeState } from "@/lib/sync/runtime-state";
import {
  buildWorkbenchExtensionMenuRegistrations,
  emptyWorkbenchExtensionMetadata,
  type WorkbenchExtensionMenuSlotConfig,
} from "@/workbench/public/extensions";
import {
  createWorkbenchStore,
  editorSelectionMenuPath,
  type MenuItem,
  type MenuPath,
  resourceContextMenuPath,
  workbenchCommandPaletteMenuPath,
  workbenchPageLocationMenuPath,
  workbenchResourceMetadataContextKey,
  workbenchResourceOwnerContextKey,
  workbenchResourceTypeContextKey,
  workbenchViewIdContextKey,
} from "@/workbench/public/index";
import type { ResolvedWorkbenchExtensionMetadata } from "./extension-localization";
import { resolveLocalizableString } from "./extension-localization";

export const projectCommandPanelSlotId = "project.commandPanel";
export const dashboardActiveResourceKindContextKey = "dashboard.activeResource.kind";
export const dashboardActiveResourceIdContextKey = "dashboard.activeResource.id";
export const dashboardActiveResourceMetadataContextKey = (key: string) => `dashboard.activeResource.metadata.${key}`;
export const dashboardEditableTemplatesContextKey = "dashboard.templates.editable";

export type DashboardExtensionMetadata = ResolvedWorkbenchExtensionMetadata;
type ExtensionMenuContribution = DashboardExtensionMetadata["menuContributions"][number];
type ExtensionWhenExpression = NonNullable<ExtensionMenuContribution["when"]>;
type ResourceScopedMenuContribution = {
  slotId: string;
  when?: { resourceType?: string[] };
};
type WorkbenchMenuResult = ReturnType<typeof buildWorkbenchExtensionMenuRegistrations>;
type BaseDashboardExtensionMenuRegistration = WorkbenchMenuResult["registrations"][number];
type DashboardExtensionMenuRegistration = Omit<BaseDashboardExtensionMenuRegistration, "menuPath" | "menuItem"> & {
  menuItems: { menuPath: MenuPath; menuItem: MenuItem }[];
};

export const emptyDashboardExtensionMetadata = emptyWorkbenchExtensionMetadata as DashboardExtensionMetadata;

const runtimeMetadata = createRuntimeState(
  () =>
    createWorkbenchStore<{ projects: ReadonlyMap<string, DashboardExtensionMetadata> }>({
      name: "dashboard.registered-extension-metadata",
      initialState: { projects: new Map() },
    }),
  (store) => store.dispose(),
);

export const subscribeDashboardExtensionMetadata = (
  listener: () => void,
  owner = getRuntimeCollections(),
  projectId?: () => string | undefined,
) =>
  projectId
    ? runtimeMetadata(owner).subscribeSelector((state) => state.projects.get(projectId() ?? ""), listener)
    : runtimeMetadata(owner).subscribe(listener);

export const setCachedDashboardExtensionMetadata = (
  projectId: string,
  metadata: DashboardExtensionMetadata,
  owner = getRuntimeCollections(),
) => {
  if (owner.isDisposed()) return;
  runtimeMetadata(owner).setState((state) => {
    if (state.projects.get(projectId) === metadata) return state;
    const projects = new Map(state.projects);
    projects.delete(projectId);
    projects.set(projectId, metadata);
    while (projects.size > 128) projects.delete(projects.keys().next().value!);
    return { projects };
  });
};

export const clearCachedDashboardExtensionMetadata = (
  projectId: string | undefined,
  owner = getRuntimeCollections(),
) => {
  if (!projectId || owner.isDisposed()) return;
  runtimeMetadata(owner).setState((state) => {
    if (!state.projects.has(projectId)) return state;
    const projects = new Map(state.projects);
    projects.delete(projectId);
    return { projects };
  });
};

export const getCachedDashboardExtensionMetadata = (projectId: string | undefined, owner = getRuntimeCollections()) =>
  projectId ? runtimeMetadata(owner).getState().projects.get(projectId) : undefined;

type ResourceKindMenuMetadata = Pick<
  DashboardExtensionMetadata["resourceKinds"][number],
  "id" | "label" | "menuSlots"
> & { extensionId?: string };

const hostResourceKinds = Object.values(workbenchResourceKindDefinitions) as ResourceKindMenuMetadata[];

// Published project slots and navigation targets follow the page. Resource-specific
// actions are redirected to the matching resource by resourceMenuRegistrations.
const menuSlotConfig = (
  resourceKind: ResourceKindMenuMetadata,
  slot: NonNullable<ResourceKindMenuMetadata["menuSlots"]>[number],
): WorkbenchExtensionMenuSlotConfig => {
  const resourceGroup = slot.label
    ? { id: `${resourceKind.extensionId ?? "pstdio"}:${resourceKind.id}:${slot.id}`, label: slot.label }
    : undefined;
  if (slot.placement === "context-menu") {
    return {
      menuPath: resourceContextMenuPath(resourceKind.id),
      group: "overflow",
      resourceGroup,
      overflowLabel: slot.label ?? `${resourceKind.label ?? "Resource"} actions`,
    };
  }
  if (slot.placement === "header-primary") {
    return { menuPath: workbenchPageLocationMenuPath, group: "primary", resourceGroup };
  }
  return {
    menuPath: workbenchPageLocationMenuPath,
    group: "overflow",
    resourceGroup,
    overflowLabel: slot.label ?? `${resourceKind.label ?? "Resource"} actions`,
  };
};

export const buildDashboardMenuSlotRegistry = (metadata: DashboardExtensionMetadata) => {
  const menuSlotsById = new Map<string, WorkbenchExtensionMenuSlotConfig>([
    [projectCommandPanelSlotId, { menuPath: workbenchCommandPaletteMenuPath }],
    [editorSlots.selection.id, { menuPath: editorSelectionMenuPath }],
  ]);
  const resourceKindsBySlotId = new Map<string, string>();
  const resourceOwnersBySlotId = new Map<string, string>();
  const resourceKinds = [
    ...hostResourceKinds,
    ...metadata.resourceKinds.map((kind) => ({ ...kind, id: kind.localId })),
  ];

  for (const resourceKind of resourceKinds) {
    for (const slot of resourceKind.menuSlots ?? []) {
      const localSlotId = `${resourceKind.id}.${slot.id}`;
      const slotId = resourceKind.extensionId
        ? `${resourceKind.extensionId}.resource-kind.${localSlotId}`
        : localSlotId;
      menuSlotsById.set(slotId, menuSlotConfig(resourceKind, slot));
      resourceKindsBySlotId.set(slotId, resourceKind.id);
      if (resourceKind.extensionId) resourceOwnersBySlotId.set(slotId, resourceKind.extensionId);
    }
  }

  return { menuSlotsById, resourceKindsBySlotId, resourceOwnersBySlotId };
};

export const dashboardMenuTargetsById = new Map<string, WorkbenchExtensionMenuSlotConfig>([
  ["workbench.nav.actions", { menuPath: workbenchPageLocationMenuPath, group: "primary" }],
  [
    "workbench.nav.overflow",
    { menuPath: workbenchPageLocationMenuPath, group: "overflow", overflowLabel: "Extension actions" },
  ],
  ["workbench.top.actions", { menuPath: workbenchPageLocationMenuPath, group: "primary" }],
  [
    "workbench.top.overflow",
    { menuPath: workbenchPageLocationMenuPath, group: "overflow", overflowLabel: "Extension actions" },
  ],
  ["workbench.commandPalette", { menuPath: workbenchCommandPaletteMenuPath }],
]);

const createWorkbenchExtensionCommandId = (contribution: { id: string }) =>
  `dashboard.extension.menu.${contribution.id}`;

const isContextPrimitive = (value: unknown) =>
  typeof value === "string" || typeof value === "number" || typeof value === "boolean";

const contextValue = (value: string | number | boolean) => JSON.stringify(String(value));

const modeTerms = (mode: ExtensionWhenExpression["mode"] | undefined) => {
  if (!mode) return [] as string[];
  const modes = Array.isArray(mode) ? mode : [mode];
  return modes.map((modeId) => `activeWorkbenchMode == ${contextValue(modeId)}`);
};

// Conditions name an extension's kind as `<publisher>.<name>.<kind>`; the workbench keys
// resources by their local kind and keeps the owner in a separate context value.
const splitResourceType = (resourceType: string) => {
  const parts = resourceType.split(".");
  if (parts.length < 3) return { owner: undefined, localType: resourceType };
  return { owner: parts.slice(0, 2).join("."), localType: parts.slice(2).join(".") };
};

export const buildDashboardWorkbenchWhenExpression = (when: ExtensionMenuContribution["when"]) => {
  if (!when) return undefined;

  const resourceTypeTerms =
    when.resourceType?.map((resourceType) => {
      const { owner, localType } = splitResourceType(resourceType);
      const typeTerm = `${workbenchResourceTypeContextKey} == ${contextValue(localType)}`;
      return owner ? `${typeTerm} && ${workbenchResourceOwnerContextKey} == ${contextValue(owner)}` : typeTerm;
    }) ?? [];
  const metadataTerms = Object.entries(when.metadata ?? {})
    .filter((entry): entry is [string, string | number | boolean] => isContextPrimitive(entry[1]))
    .map(([key, value]) => `${workbenchResourceMetadataContextKey(key)} == ${contextValue(value)}`);
  const activeModeTerms = modeTerms(when.mode);
  const viewTerms = modeTerms(when.viewId).map((term) =>
    term.replace("activeWorkbenchMode", workbenchViewIdContextKey),
  );

  const modeBranches = activeModeTerms.length > 0 ? activeModeTerms : [undefined];
  const resourceBranches = resourceTypeTerms.length > 0 ? resourceTypeTerms : [undefined];
  const viewBranches = viewTerms.length > 0 ? viewTerms : [undefined];

  return modeBranches
    .flatMap((modeTerm) =>
      resourceBranches.flatMap((resourceTerm) =>
        viewBranches.map((viewTerm) =>
          [modeTerm, resourceTerm, viewTerm, ...metadataTerms].filter(Boolean).join(" && "),
        ),
      ),
    )
    .filter(Boolean)
    .join(" || ");
};

const contextMenuResourceKinds = (
  contribution: ResourceScopedMenuContribution,
  resourceKindsBySlotId: ReadonlyMap<string, string>,
) => {
  const resourceTypes = contribution.when?.resourceType ?? [];
  if (resourceTypes.length > 0) return resourceTypes.map((resourceType) => splitResourceType(resourceType).localType);

  const slotResourceKind = resourceKindsBySlotId.get(contribution.slotId);
  return slotResourceKind && slotResourceKind !== "project" ? [slotResourceKind] : [];
};

const resourceMenuRegistrations = (
  registration: BaseDashboardExtensionMenuRegistration,
  resourceKindsBySlotId: ReadonlyMap<string, string>,
) =>
  contextMenuResourceKinds(registration.contribution, resourceKindsBySlotId).map((resourceKind) => ({
    menuPath: resourceContextMenuPath(resourceKind),
    menuItem: { ...registration.menuItem },
  }));

export const buildDashboardExtensionMenuRegistrations = (
  metadata: DashboardExtensionMetadata,
  resolveString: typeof resolveLocalizableString = resolveLocalizableString,
) => {
  const { menuSlotsById, resourceKindsBySlotId, resourceOwnersBySlotId } = buildDashboardMenuSlotRegistry(metadata);
  const result = buildWorkbenchExtensionMenuRegistrations({
    metadata,
    menuSlotsById,
    menuTargetsById: dashboardMenuTargetsById,
    createCommandId: createWorkbenchExtensionCommandId,
    resolveString,
    createWhenExpression: (contribution) => {
      const resourceKind = contribution.target ? undefined : resourceKindsBySlotId.get(contribution.slotId);
      const defaultWhen =
        resourceKind && resourceKind !== "project"
          ? `${workbenchResourceTypeContextKey} == ${contextValue(resourceKind)}`
          : undefined;
      const owner = contribution.target ? undefined : resourceOwnersBySlotId.get(contribution.slotId);
      const ownerWhen = owner ? `${workbenchResourceOwnerContextKey} == ${contextValue(owner)}` : undefined;
      const contributionWhen = buildDashboardWorkbenchWhenExpression(contribution.when);
      return (
        (contributionWhen?.split(" || ") ?? [undefined])
          .map((branch) => [defaultWhen, ownerWhen, branch].filter(Boolean).join(" && "))
          .filter(Boolean)
          .join(" || ") || undefined
      );
    },
  });
  const registrations = result.registrations.map((registration): DashboardExtensionMenuRegistration => {
    const resourceMenuItems = resourceMenuRegistrations(registration, resourceKindsBySlotId);
    const { menuItem, menuPath, ...rest } = registration;
    return {
      ...rest,
      menuItems: resourceMenuItems.length > 0 ? resourceMenuItems : [{ menuPath, menuItem }],
    };
  });
  return { registrations, unresolved: result.unresolved, menuSlotsById };
};
