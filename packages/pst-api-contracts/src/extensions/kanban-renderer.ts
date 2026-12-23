import { z } from "zod";
import { viewFilterGroupSchema, viewFilterRuleSchema, viewSortsSchema } from "./collection-view";
import { extensionParamObjectSchema } from "./commands";
import { localizableStringSchema } from "./common";
import { navigationTargetSchema } from "./navigation-target-metadata";
import { extensionRendererRecordBaseSchema } from "./renderers";
import { viewToolbarActionRecordSchema } from "./view-toolbar-action";

const kanbanRendererEnumOptionSchema = z.object({
  value: z.string(),
  label: localizableStringSchema,
  color: z.string().optional(),
  icon: z.string().nullable().optional(),
  note: localizableStringSchema.optional(),
  noteAction: navigationTargetSchema.optional(),
  canCreate: z.boolean().optional(),
  contextMenuActions: z
    .array(
      z.object({
        id: z.string(),
        label: localizableStringSchema,
        action: navigationTargetSchema,
        disabled: z.boolean().optional(),
      }),
    )
    .optional(),
});

const kanbanRendererAttributeTypeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("enum"), options: z.array(kanbanRendererEnumOptionSchema) }),
  z.object({ kind: z.literal("enum-multi"), options: z.array(kanbanRendererEnumOptionSchema) }),
  z.object({ kind: z.literal("boolean"), legacyValues: z.record(z.string(), z.boolean()).optional() }),
  z.object({ kind: z.literal("string") }),
  z.object({ kind: z.literal("date") }),
  z.object({ kind: z.literal("number") }),
  z.object({ kind: z.literal("user") }),
]);

const kanbanRendererAttributeDisplaySchema = z.union([
  z.object({ kind: z.literal("badge-list"), itemsAttributeId: z.string() }),
  z
    .object({ kind: z.string() })
    .passthrough()
    .refine((display) => display.kind !== "badge-list"),
]);

const kanbanRendererAttributeSchema = z.object({
  id: z.string(),
  label: localizableStringSchema,
  type: kanbanRendererAttributeTypeSchema,
  filterable: z.boolean().optional(),
  groupable: z.boolean().optional(),
  sortable: z.boolean().optional(),
  displayable: z.boolean().optional(),
  editable: z.boolean().optional(),
  display: kanbanRendererAttributeDisplaySchema.optional(),
});

/** Board display settings stored in a view. Order lives in the view's sorts. */
export const kanbanViewSettingsSchema = z.object({
  viewMode: z.enum(["board", "list"]),
  columnGrouping: z.string(),
  rowGrouping: z.string(),
  swimlanes: z
    .object({ field: z.string().min(1), values: z.array(z.string()).min(1).optional() })
    .strict()
    .or(z.literal("extension"))
    .nullable()
    .optional(),
  subGroupings: z.array(z.string()).optional(),
  displayProperties: z.array(z.string()),
  showChildren: z.boolean().optional(),
});

export const kanbanRendererSavedViewSchema = z.object({
  id: z.string(),
  title: localizableStringSchema,
  settings: kanbanViewSettingsSchema,
  filter: viewFilterGroupSchema,
  sorts: viewSortsSchema,
});

const extensionKanbanRendererCreateRowSchema = z.object({
  commandId: z.string(),
  title: localizableStringSchema.optional(),
  submitLabel: localizableStringSchema.optional(),
  presentation: z.enum(["inline", "command"]).optional(),
  columnParam: z.string().optional(),
  params: extensionParamObjectSchema.optional(),
  attributesParam: z.string().optional(),
  attachments: z
    .object({
      commandId: z.string(),
      resourceParam: z.string(),
      fileParam: z.string(),
    })
    .optional(),
  labels: z
    .object({
      cancel: localizableStringSchema.optional(),
      properties: localizableStringSchema.optional(),
      submitError: localizableStringSchema.optional(),
      removeFile: localizableStringSchema.optional(),
    })
    .optional(),
});

const extensionKanbanRendererRowActionSchema = z.object({
  id: z.string(),
  label: localizableStringSchema,
  icon: z.string().optional(),
  commandId: z.string(),
  destructive: z.boolean().optional(),
});

export const kanbanLaneRecordSchema = z.object({
  extensionId: z.string().min(1),
  viewId: z.string().min(1),
  columnGrouping: z.string().min(1).optional(),
  queryHandlerId: z.string().min(1),
  disclosureHandlerId: z.string().min(1).optional(),
  refreshEventIds: z.array(z.string()).optional(),
});

const laneScope = z.object({
  projectId: z.string().min(1),
  viewId: z.string().min(1),
  columnKeys: z.array(z.string()),
  filter: viewFilterGroupSchema.optional(),
  sorts: viewSortsSchema.optional(),
});
export const kanbanLaneQuerySchema = laneScope.extend({
  rowId: z.string().min(1).optional(),
  cursor: z.string().optional(),
  limit: z.number().int().min(1).max(100),
});
export const kanbanLaneDisclosureSchema = laneScope.extend({ rowId: z.string().min(1) });
export const kanbanLanePageSchema = z.object({
  baseRule: viewFilterRuleSchema.optional(),
  rows: z
    .array(z.object({ id: z.string().min(1), columnKey: z.string(), title: z.string(), rule: viewFilterRuleSchema }))
    .max(100),
  nextCursor: z.string().nullable(),
});
export const kanbanLanePageMatchesQuery = (
  page: z.infer<typeof kanbanLanePageSchema>,
  query: z.infer<typeof kanbanLaneQuerySchema>,
) =>
  page.rows.length <= (query.rowId ? 1 : query.limit) &&
  page.rows.every((row) => query.columnKeys.includes(row.columnKey) && (!query.rowId || row.id === query.rowId)) &&
  (!query.rowId || page.nextCursor === null);

export const kanbanLaneDetailsSchema = z
  .object({ fields: z.array(z.object({ label: z.string(), value: z.string() })) })
  .nullable();

export const extensionKanbanRendererRecordSchema = extensionRendererRecordBaseSchema.extend({
  kind: z.enum(["kanban", "resourceList"]).optional(),
  lane: kanbanLaneRecordSchema.optional(),
  queryMode: z.literal("paged").optional(),
  initialPageSize: z.number().int().positive().optional(),
  toolbarActions: z.array(viewToolbarActionRecordSchema).optional(),
  extensionInstanceId: z.string().optional(),
  attributes: z.array(kanbanRendererAttributeSchema).optional(),
  queryHandlerId: z.string(),
  attributeChangeHandlerId: z.string().optional(),
  moveHandlerId: z.string().optional(),
  supportsFieldsOnly: z.boolean().optional(),
  schemaRefreshEventIds: z.array(z.string()).optional(),
  columnActionHandlerId: z.string().optional(),
  createRow: extensionKanbanRendererCreateRowSchema.optional(),
  rowActions: z.array(extensionKanbanRendererRowActionSchema).optional(),
  rowActivationHandlerId: z.string().optional(),
  defaultSettings: kanbanViewSettingsSchema.partial().optional(),
  defaultFilter: viewFilterGroupSchema.optional(),
  defaultSorts: viewSortsSchema.optional(),
  defaultViews: z.array(kanbanRendererSavedViewSchema).optional(),
  defaultActiveViewId: z.string().optional(),
  hideToolbar: z.boolean().optional(),
  layout: z
    .object({
      toolbar: z.enum(["top", "bottom"]),
      card: z
        .array(z.enum(["heading", "title", "properties"]))
        .length(3)
        .refine((parts) => new Set(parts).size === 3),
    })
    .optional(),
});

export const extensionCommandPaletteResourceRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  title: localizableStringSchema,
  resourceKind: z.string().optional(),
  resourceKindExtensionId: z.string().optional(),
  queryHandlerId: z.string(),
  refreshEventIds: z.array(z.string().min(1)).optional(),
});

export type ExtensionKanbanRendererRecord = z.infer<typeof extensionKanbanRendererRecordSchema>;
export type ExtensionCommandPaletteResourceRecord = z.infer<typeof extensionCommandPaletteResourceRecordSchema>;
export type WorkbenchExtensionKanbanRendererRecord = z.infer<typeof extensionKanbanRendererRecordSchema>;
export type WorkbenchExtensionCommandPaletteResourceRecord = z.infer<
  typeof extensionCommandPaletteResourceRecordSchema
>;
