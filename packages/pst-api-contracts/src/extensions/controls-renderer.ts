import { z } from "zod";
import { controlValuesSchema } from "./control-declarations";
import { extensionRendererRecordBaseSchema } from "./renderers";
import { viewToolbarActionRecordSchema } from "./view-toolbar-action";

export const extensionControlsRendererRecordSchema = extensionRendererRecordBaseSchema.extend({
  toolbarActions: z.array(viewToolbarActionRecordSchema).optional(),
  queryHandlerId: z.string(),
  valueChangeHandlerId: z.string().optional(),
  applyHandlerId: z.string().optional(),
  resetHandlerId: z.string().optional(),
  defaultValues: controlValuesSchema.optional(),
  density: z.enum(["compact"]).optional(),
});

export type ExtensionControlsRendererRecord = z.infer<typeof extensionControlsRendererRecordSchema>;
export type WorkbenchExtensionControlsRendererRecord = z.infer<typeof extensionControlsRendererRecordSchema>;
