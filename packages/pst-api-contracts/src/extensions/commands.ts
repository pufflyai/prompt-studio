import { z } from "zod";
import {
  extensionPlacementSchema,
  extensionWhenExpressionSchema,
  jsonObjectSchema,
  localizableStringSchema,
} from "./common";
import { workbenchMenuTargetSchema } from "./targets";
import { actionLayoutSchema } from "./view-presentation";

const commandParamDescriptorSchema = z
  .object({ type: z.string(), description: localizableStringSchema.optional() })
  .catchall(z.unknown());

export const extensionCommandRecordSchema = z.object({
  id: z.string(),
  /** Structured identity for clients that retain historical contribution references. */
  localId: z.string().optional(),
  extensionId: z.string(),
  /** The extension's display name, or its package name. */
  extensionName: z.string().optional(),
  title: localizableStringSchema,
  description: localizableStringSchema.optional(),
  /** Runtime ids of the contracts this command implements. */
  implements: z.array(z.string()).optional(),
  cliPath: z.string().optional(),
  cliAliases: z.array(z.string()).optional(),
  examples: z.array(z.string()).optional(),
  automation: z.boolean().optional(),
  requiresOwnerConfirmation: z.literal(true).optional(),
  copyResultToClipboard: z.boolean().optional(),
  mutating: z.boolean().optional(),
  readOnly: z.literal(true).optional(),
  confirmation: z
    .object({
      kind: z.literal("delete"),
      confirmedParam: z.string(),
      subjectParam: z.string().optional(),
      description: localizableStringSchema.optional(),
      buttonLabel: localizableStringSchema.optional(),
    })
    .optional(),
  resourceMutation: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("rename"), resourceType: z.string(), idParam: z.string(), labelParam: z.string() }),
      z.object({ kind: z.literal("remove"), resourceType: z.string(), idParam: z.string() }),
    ])
    .optional(),
  params: z.record(z.string(), commandParamDescriptorSchema).optional(),
});

export const extensionParamObjectSchema = z.record(z.string(), commandParamDescriptorSchema);

export const extensionMiddlewareRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  commandId: z.string(),
});

export const extensionHookRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  eventId: z.string(),
});

export const extensionScheduleRecordSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  cron: z.string(),
  commandId: z.string(),
});

export const workbenchExtensionAutomationRecordSchema = z.object({
  id: z.string(),
  localId: z.string(),
  extensionId: z.string(),
  extensionInstanceId: z.string().optional(),
  title: localizableStringSchema,
  cron: z.string(),
  commandId: z.string(),
  enabled: z.boolean(),
});

export const extensionMenuContributionSchema = z.object({
  layout: actionLayoutSchema.optional(),
  id: z.string(),
  extensionId: z.string(),
  commandId: z.string(),
  slotId: z.string(),
  target: workbenchMenuTargetSchema.optional(),
  label: localizableStringSchema,
  group: z.string().optional(),
  placement: extensionPlacementSchema.optional(),
  icon: z.string().optional(),
  presentation: z.enum(["menu-item", "button", "icon-button"]).optional(),
  params: jsonObjectSchema.optional(),
  when: extensionWhenExpressionSchema.optional(),
  disabledWhen: extensionWhenExpressionSchema.optional(),
  disabledReason: localizableStringSchema.optional(),
});

export const extensionCommandPaletteContributionSchema = z.object({
  id: z.string(),
  extensionId: z.string(),
  commandId: z.string(),
  label: localizableStringSchema,
  group: z.string().optional(),
  placement: extensionPlacementSchema.optional(),
  icon: z.string().optional(),
  params: jsonObjectSchema.optional(),
  when: extensionWhenExpressionSchema.optional(),
});

export type ExtensionCommandRecord = z.infer<typeof extensionCommandRecordSchema>;
export type ExtensionMiddlewareRecord = z.infer<typeof extensionMiddlewareRecordSchema>;
export type ExtensionHookRecord = z.infer<typeof extensionHookRecordSchema>;
export type ExtensionScheduleRecord = z.infer<typeof extensionScheduleRecordSchema>;
export type WorkbenchExtensionAutomationRecord = z.infer<typeof workbenchExtensionAutomationRecordSchema>;
export type ExtensionMenuContribution = z.infer<typeof extensionMenuContributionSchema>;
export type ExtensionCommandPaletteContribution = z.infer<typeof extensionCommandPaletteContributionSchema>;
