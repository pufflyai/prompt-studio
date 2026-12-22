import { z } from "zod";
import { viewFilterConditionSchema, viewFilterGroupSchema, viewSortsSchema } from "./extensions/collection-view";
import { dataTableRendererSettingsSchema } from "./extensions/data-table-renderer";
import { kanbanViewSettingsSchema } from "./extensions/kanban-renderer";

export const boardFieldSchema = z.object({
  id: z.string(),
  label: z.string(),
  kind: z.enum(["enum", "enum-multi", "status", "string", "date", "number", "boolean", "user"]),
  /** Derived from `kind`. Never stored. */
  conditions: z.array(viewFilterConditionSchema),
  filterable: z.boolean(),
  groupable: z.boolean(),
  sortable: z.boolean(),
  displayable: z.boolean(),
  legacyValues: z.record(z.string(), z.boolean()).optional(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).optional(),
});
export const boardSummarySchema = z.object({
  id: z.string(),
  title: z.string(),
  kind: z.enum(["collection", "kanban", "resourceList", "dataTable"]),
  extensionId: z.string().nullable(),
  fields: z.array(boardFieldSchema),
});
export const boardViewSettingsSchema = z.union([kanbanViewSettingsSchema, dataTableRendererSettingsSchema]);
export const boardViewSchema = z.object({
  id: z.string(),
  boardId: z.string(),
  title: z.string(),
  settings: boardViewSettingsSchema,
  filter: viewFilterGroupSchema,
  sorts: viewSortsSchema,
  builtIn: z.boolean(),
});
export const boardViewsSchema = z.object({ views: z.array(boardViewSchema), defaultViewId: z.string() });
export const boardViewUpdateSchema = z
  .object({
    title: z.string().trim().min(1).optional(),
    // Strict, so a table setting never matches the board shape and loses its keys.
    settings: z
      .union([kanbanViewSettingsSchema.partial().strict(), dataTableRendererSettingsSchema.partial().strict()])
      .optional(),
    filter: viewFilterGroupSchema.optional(),
    sorts: viewSortsSchema.optional(),
  })
  .strict();
export const boardViewCreateSchema = boardViewUpdateSchema.extend({
  title: z.string().trim().min(1),
  copyFrom: z.string().optional(),
});
export type BoardSummary = z.infer<typeof boardSummarySchema>;
export type BoardField = z.infer<typeof boardFieldSchema>;
export type BoardView = z.infer<typeof boardViewSchema>;
export type BoardViews = z.infer<typeof boardViewsSchema>;
export type BoardViewSettings = z.infer<typeof boardViewSettingsSchema>;
export type BoardViewCreate = z.infer<typeof boardViewCreateSchema>;
export type BoardViewUpdate = z.infer<typeof boardViewUpdateSchema>;

// The released sync field name remains an alias of the stable extension owner.
export const boardDefaultSyncRow = <T extends { project_id: string; extension_id: string | null; board_id: string }>(
  row: T,
) => {
  const { extension_id, ...value } = row;
  return {
    ...value,
    extension_instance_id: extension_id,
    id: JSON.stringify([row.project_id, extension_id, row.board_id]),
  };
};
export const boardViewSyncRow = <T extends { extension_id: string | null; is_default: boolean }>(row: T) => {
  const { extension_id, is_default, ...value } = row;
  return { ...value, extension_instance_id: extension_id };
};
