import { z } from "zod";
import { dockedWorkbenchRegions, extensionPanelRegions } from "../extension-kernel/types/composition";
import { projectCompositionSchema } from "../project-composition";
import { resourceActivityCapabilitiesSchema } from "../resource-activity";
import { chatRendererSnapshotSchema } from "./chat-renderer";
import {
  extensionCommandPaletteContributionSchema,
  extensionCommandRecordSchema,
  extensionMenuContributionSchema,
  workbenchExtensionAutomationRecordSchema,
} from "./commands";
import {
  extensionDiagnosticSchema,
  extensionRecordSchema,
  jsonObjectSchema,
  localizableStringSchema,
  workbenchExtensionWebviewSchema,
} from "./common";
import { workbenchExtensionConnectionRecordSchema } from "./connections";
import { extensionControlsRendererRecordSchema } from "./controls-renderer";
import { extensionDataTableRendererRecordSchema } from "./data-table-renderer";
import {
  extensionCommandPaletteResourceRecordSchema,
  extensionKanbanRendererRecordSchema,
  kanbanLaneRecordSchema,
} from "./kanban-renderer";
import { extensionKeybindingRecordSchema } from "./keybindings";
import { navigationTargetSchema } from "./navigation-target-metadata";
import { workbenchExtensionPageRecordSchema } from "./page-metadata";
import { regionSettingsSchema, workbenchPlacementPresentationSchema } from "./placement-metadata";
import { workbenchHarnessRecordSchema, workbenchWorkspaceTypeRecordSchema } from "./provider-metadata";
import { extensionFileRendererRecordSchema, extensionTreeRendererRecordSchema } from "./renderers";
import { placementItemSchema } from "./resource-binding-metadata";
import { resourceHierarchyProviderMetadataSchema, resourcePresentationRecordSchema } from "./resource-presentation";
import { extensionSettingDefinitionRecordSchema, extensionSettingsSectionRecordSchema } from "./settings";
import { viewContentSchema, viewPresentationSchema } from "./view-presentation";
import { viewToolbarActionSchema } from "./view-toolbar-action";
import { resourceChangeProviderMetadataSchema } from "./workbench-resource-changes";

const contributionRefSchema = <Kind extends string>(kind: Kind) =>
  z.object({ extensionId: z.string(), kind: z.literal(kind), id: z.string() });

const commandRefSchema = contributionRefSchema("command");
const modeRefSchema = contributionRefSchema("mode");
const pageRefSchema = contributionRefSchema("page");
const resourceKindRefSchema = contributionRefSchema("resource-kind");
const settingsSectionRefSchema = contributionRefSchema("settings-section");
const viewRefSchema = contributionRefSchema("view");

const normalizedWhenSchema = z.object({
  mode: z.union([modeRefSchema, z.array(modeRefSchema)]).optional(),
  source: z.array(z.enum(["cli", "dashboard", "api", "schedule", "event", "automation", "command-panel"])).optional(),
  view: z.union([viewRefSchema, z.array(viewRefSchema)]).optional(),
  resourceType: z.array(resourceKindRefSchema).optional(),
  metadata: jsonObjectSchema.optional(),
});

const rendererBaseOmissions = {
  presentation: true,
  id: true,
  extensionId: true,
  title: true,
  icon: true,
} as const;

const commandActionSchema = z.object({
  id: z.string(),
  label: localizableStringSchema,
  icon: z.string().optional(),
  destructive: z.boolean().optional(),
  command: commandRefSchema,
});

const kanbanCreateRowSchema = z.object({
  command: commandRefSchema,
  title: localizableStringSchema.optional(),
  submitLabel: localizableStringSchema.optional(),
  presentation: z.enum(["inline", "command"]).optional(),
  columnParam: z.string().optional(),
  params: z.record(z.string(), z.unknown()).optional(),
  attributesParam: z.string().optional(),
  attachments: z.object({ command: commandRefSchema, resourceParam: z.string(), fileParam: z.string() }).optional(),
  labels: z
    .object({
      cancel: localizableStringSchema.optional(),
      properties: localizableStringSchema.optional(),
      submitError: localizableStringSchema.optional(),
      removeFile: localizableStringSchema.optional(),
    })
    .optional(),
});

const webviewBodySchema = z.object({ kind: z.literal("webview"), webview: workbenchExtensionWebviewSchema });
const treeBodySchema = extensionTreeRendererRecordSchema
  .omit(rendererBaseOmissions)
  .extend({ kind: z.literal("tree") });
const fileBodySchema = extensionFileRendererRecordSchema
  .omit(rendererBaseOmissions)
  .extend({ kind: z.literal("file") });
const controlsBodySchema = extensionControlsRendererRecordSchema
  .omit({ ...rendererBaseOmissions, toolbarActions: true })
  .extend({
    kind: z.literal("controls"),
    toolbarActions: z.array(viewToolbarActionSchema.extend({ command: commandRefSchema })).optional(),
  });
const kanbanBodySchema = extensionKanbanRendererRecordSchema
  .omit({ ...rendererBaseOmissions, createRow: true, rowActions: true, toolbarActions: true })
  .extend({
    kind: z.literal("kanban"),
    createRow: kanbanCreateRowSchema.optional(),
    rowActions: z.array(commandActionSchema).optional(),
    toolbarActions: z.array(viewToolbarActionSchema.extend({ command: commandRefSchema })).optional(),
  });
const dataTableBodySchema = extensionDataTableRendererRecordSchema
  .omit({ ...rendererBaseOmissions, selectionActions: true, rowActions: true, toolbarActions: true })
  .extend({
    kind: z.literal("dataTable"),
    selectionActions: z.array(commandActionSchema).optional(),
    rowActions: z.array(commandActionSchema).optional(),
    toolbarActions: z.array(viewToolbarActionSchema.extend({ command: commandRefSchema })).optional(),
  });

export const workbenchExtensionViewBodySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("actionBar"),
    orientation: z.enum(["vertical", "horizontal"]).optional(),
    queryHandlerId: z.string(),
    refreshEventIds: z.array(z.string()).optional(),
  }),
  z.object({
    kind: z.literal("terminal"),
    resourceKind: z.string().optional(),
    sessionHandlerId: z.string(),
  }),
  z.object({
    kind: z.literal("chat"),
    draftKey: z.string().min(1),
    // Runtimes before PS-1405 also sent a recovery handler here; it is dropped.
    browserDraft: z.object({}).optional(),
    initial: chatRendererSnapshotSchema.optional(),
    queryHandlerId: z.string(),
    actionHandlerId: z.string(),
    loadDraftHandlerId: z.string().optional(),
    saveDraftHandlerId: z.string().optional(),
    resolveLinkHandlerId: z.string().optional(),
    resolveImageHandlerId: z.string().optional(),
    stream: commandRefSchema.optional(),
    refreshEventIds: z.array(z.string()).optional(),
    resourceKind: z.string().optional(),
    emptyTitle: localizableStringSchema.optional(),
    emptyDescription: localizableStringSchema.optional(),
  }),
  webviewBodySchema,
  treeBodySchema,
  fileBodySchema,
  controlsBodySchema,
  kanbanBodySchema,
  kanbanBodySchema.extend({ kind: z.literal("resourceList") }),
  dataTableBodySchema,
]);

export const workbenchExtensionViewRecordSchema = z
  .object({
    header: z.object({ view: viewRefSchema }).optional(),
    id: z.string(),
    localId: z.string(),
    extensionId: z.string(),
    title: localizableStringSchema,
    icon: z.string().optional(),
    content: viewContentSchema.optional(),
    live: z.strictObject({ queryHandlerId: z.string(), refreshEventIds: z.array(z.string()).optional() }).optional(),
    presentation: viewPresentationSchema.optional(),
    body: workbenchExtensionViewBodySchema,
  })
  .refine(
    (view) => !view.presentation || view.presentation.kind === view.body.kind,
    "Presentation does not match the view source",
  );

const workbenchExtensionModeRecordSchema = z.object({
  id: z.string(),
  localId: z.string(),
  extensionId: z.string(),
  label: localizableStringSchema,
  icon: z.string().optional(),
  regions: z.array(z.enum(extensionPanelRegions)),
  floatingPanels: z.enum(["visible", "hidden"]).optional(),
  canFullscreen: z.boolean().optional(),
  singleHeader: z.boolean().optional(),
  regionSettings: z.partialRecord(z.enum(dockedWorkbenchRegions), regionSettingsSchema).optional(),
  defaultTheme: contributionRefSchema("theme").optional(),
  chrome: z
    .partialRecord(z.enum(["nav", "sidenav", "activity", "status"]), z.union([viewRefSchema, z.literal(false)]))
    .optional(),
});

const workbenchExtensionPlacementRecordSchema = workbenchPlacementPresentationSchema.extend({
  replaces: z.array(z.object({ kind: z.literal("page-slot"), page: pageRefSchema, id: z.string() })).optional(),
  id: z.string(),
  localId: z.string(),
  extensionId: z.string(),
  mode: modeRefSchema,
  item: placementItemSchema,
  region: z.enum(extensionPanelRegions),
  order: z.number().optional(),
  addableIn: z.array(z.enum(extensionPanelRegions)).optional(),
  movableTo: z.array(z.enum(extensionPanelRegions)).optional(),
});

const workbenchExtensionViewMenuRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  owner: viewRefSchema,
  view: viewRefSchema,
  side: z.enum(["left", "right", "bottom"]),
  group: z.string().optional(),
  placement: z.enum(["first", "default", "last"]).optional(),
  hostTreeHeader: z.enum(["default", "none"]).optional(),
  hostTreeFooter: z.enum(["default", "none"]).optional(),
});

const workbenchExtensionNavigationItemRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  owner: z.union([modeRefSchema, pageRefSchema]),
  slot: z.enum(["header", "content", "footer"]),
  label: localizableStringSchema,
  icon: z.string().optional(),
  group: z.string().optional(),
  when: normalizedWhenSchema.optional(),
  action: navigationTargetSchema,
  activityRefreshEvents: z.array(z.string()).optional(),
  /** Row fields that can change the item's activity. Events naming only other fields skip the refresh. */
  activityRefreshFields: z.array(z.string()).optional(),
});

const workbenchExtensionNavigationTreeRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  owner: z.union([modeRefSchema, pageRefSchema]),
  slot: z.enum(["header", "content", "footer"]),
  view: viewRefSchema,
  resourceScope: z.enum(["project", "selection"]).optional(),
});

const workbenchExtensionResourceKindRecordSchema = z.object({
  activity: resourceActivityCapabilitiesSchema.optional(),
  activityHandoff: z.boolean().optional(),
  id: z.string(),
  localId: z.string(),
  extensionId: z.string(),
  label: localizableStringSchema.optional(),
  icon: z.string().optional(),
  resolveCommand: z.string().optional(),
  resolveManyCommand: z.string().optional(),
  relatedOpeningsCommand: z.string().optional(),
  paths: z.array(z.object({ prefix: z.string(), resolveCommand: z.string() })).optional(),
  menuSlots: z
    .array(
      z.object({
        id: z.string(),
        placement: z.enum(["header-primary", "header-overflow", "context-menu"]),
        label: localizableStringSchema.optional(),
        access: z.enum(["owner", "public"]),
        order: z.number().optional(),
      }),
    )
    .optional(),
});

const workbenchExtensionSettingsPanelRecordSchema = z.object({
  id: z.string(),
  localId: z.string().optional(),
  extensionId: z.string(),
  view: viewRefSchema,
  slot: z.object({ id: z.string() }),
  section: settingsSectionRefSchema.optional(),
  settingKeys: z.array(z.string()).optional(),
});

const workbenchExtensionStatusBarItemRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  view: viewRefSchema.optional(),
  label: localizableStringSchema.optional(),
  icon: z.string().optional(),
  popover: viewRefSchema.optional(),
  activityRefreshEvents: z.array(z.string()).optional(),
  activityRefreshFields: z.array(z.string()).optional(),
  slot: z.object({ id: z.string() }),
  order: z.number().optional(),
  when: normalizedWhenSchema.optional(),
});

const workbenchExtensionAssetRecordSchema = z.object({
  id: z.string(),
  localId: z.string(),
  extensionId: z.string(),
  title: localizableStringSchema.optional(),
});

export const workbenchExtensionMetadataSchema = z.object({
  /** Only the Records provider requires an extension-owned kind for saved views. */
  requiresSavedViewKind: z.boolean().optional(),
  composition: projectCompositionSchema.optional(),
  projectSetups: z
    .array(z.object({ extensionId: z.string(), view: viewRefSchema, hiddenSetting: z.string().optional() }))
    .optional(),
  extensions: z.array(extensionRecordSchema),
  commands: z.array(extensionCommandRecordSchema),
  menuContributions: z.array(extensionMenuContributionSchema),
  commandPaletteContributions: z.array(extensionCommandPaletteContributionSchema).optional(),
  modes: z.array(workbenchExtensionModeRecordSchema),
  pages: z.array(workbenchExtensionPageRecordSchema),
  views: z.array(workbenchExtensionViewRecordSchema),
  viewMenus: z.array(workbenchExtensionViewMenuRecordSchema),
  placements: z.array(workbenchExtensionPlacementRecordSchema),
  resourceChangeProviders: z.array(resourceChangeProviderMetadataSchema).optional(),
  resourceKinds: z.array(workbenchExtensionResourceKindRecordSchema),
  boardLanes: z.array(kanbanLaneRecordSchema).optional(),
  resourcePresentations: z.array(resourcePresentationRecordSchema).optional(),
  resourceHierarchyProviders: z.array(resourceHierarchyProviderMetadataSchema).optional(),
  navigationItems: z.array(workbenchExtensionNavigationItemRecordSchema),
  navigationTrees: z.array(workbenchExtensionNavigationTreeRecordSchema),
  statusBarItems: z.array(workbenchExtensionStatusBarItemRecordSchema),
  activityItems: z
    .array(
      z.object({
        id: z.string(),
        extensionId: z.string(),
        title: localizableStringSchema,
        icon: z.string(),
        modes: z.array(modeRefSchema),
        placement: z.enum(["first", "default", "last"]).optional(),
        command: commandRefSchema,
        params: jsonObjectSchema.optional(),
      }),
    )
    .optional(),
  settingsSections: z.array(extensionSettingsSectionRecordSchema).optional(),
  settingsPanels: z.array(workbenchExtensionSettingsPanelRecordSchema),
  commandPaletteResources: z.array(extensionCommandPaletteResourceRecordSchema).optional(),
  keybindings: z.array(extensionKeybindingRecordSchema).optional(),
  settingsDefinitions: z.array(extensionSettingDefinitionRecordSchema).optional(),
  automations: z.array(workbenchExtensionAutomationRecordSchema).optional(),
  connections: z.array(workbenchExtensionConnectionRecordSchema).optional(),
  workspaceTypes: z.array(workbenchWorkspaceTypeRecordSchema).optional(),
  harnesses: z.array(workbenchHarnessRecordSchema).optional(),
  skills: z.array(workbenchExtensionAssetRecordSchema).optional(),
  templates: z.array(workbenchExtensionAssetRecordSchema).optional(),
  templateTypes: z
    .array(
      z.object({
        id: z.string(),
        localId: z.string(),
        extensionId: z.string(),
        label: localizableStringSchema,
        description: localizableStringSchema.optional(),
        order: z.number().optional(),
        commands: z.object({ list: z.string(), read: z.string(), save: z.string(), delete: z.string() }).optional(),
      }),
    )
    .optional(),
  themes: z.array(workbenchExtensionAssetRecordSchema).optional(),
  diagnostics: z.array(extensionDiagnosticSchema),
});

export type WorkbenchExtensionMetadata = z.infer<typeof workbenchExtensionMetadataSchema>;
export type WorkbenchExtensionViewRecord = z.infer<typeof workbenchExtensionViewRecordSchema>;
export type WorkbenchExtensionViewBody = z.infer<typeof workbenchExtensionViewBodySchema>;
export type WorkbenchExtensionHarnessRecord = NonNullable<WorkbenchExtensionMetadata["harnesses"]>[number];
