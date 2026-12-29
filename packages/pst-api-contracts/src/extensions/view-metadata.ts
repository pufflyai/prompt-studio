import { z } from "zod";
import { chatRendererSnapshotSchema } from "./chat-renderer";
import { localizableStringSchema, workbenchExtensionWebviewSchema } from "./common";
import { extensionControlsRendererRecordSchema } from "./controls-renderer";
import { extensionDataTableRendererRecordSchema } from "./data-table-renderer";
import { extensionKanbanRendererRecordSchema } from "./kanban-renderer";
import { extensionFileRendererRecordSchema, extensionTreeRendererRecordSchema } from "./renderers";
import { viewContentSchema, viewPresentationSchema } from "./view-presentation";
import { viewToolbarActionSchema } from "./view-toolbar-action";
import { contributionRefSchema, viewRefSchema } from "./workbench-refs-metadata";

const commandRefSchema = contributionRefSchema("command");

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
    kind: z.literal("tabs"),
    default: z.string().optional(),
    tabs: z
      .array(
        z.object({
          id: z.string(),
          title: localizableStringSchema,
          icon: z.string().optional(),
          view: viewRefSchema,
        }),
      )
      .min(1),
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

export type WorkbenchExtensionViewRecord = z.infer<typeof workbenchExtensionViewRecordSchema>;
export type WorkbenchExtensionViewBody = z.infer<typeof workbenchExtensionViewBodySchema>;
