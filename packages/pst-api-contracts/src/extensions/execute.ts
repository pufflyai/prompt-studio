import { z } from "zod";
import type { JsonValue, NavigationTarget, Struct } from "../extension-kernel";
import { queryChangeEnvelopeSchema } from "../extension-kernel/query-change";
import { createCommandOutcomeSchema, validatedCommandOutcomeSchema } from "./command-outcome";
import { commandSourceSchema, extensionSlotKindSchema, jsonObjectSchema } from "./common";
import { navigationTargetSchema } from "./navigation-target-metadata";
import { pageParamValueSchema } from "./page-params-schema";
import { extensionResourceRefSchema } from "./resource-ref";
import { workbenchAttachmentTargetSchema } from "./targets";

export { extensionResourceRefSchema } from "./resource-ref";

export const extensionSlotInvocationSchema = z.object({
  id: z.string(),
  kind: extensionSlotKindSchema,
  context: jsonObjectSchema,
});

export const extensionAttachmentInvocationSchema = z.object({
  target: workbenchAttachmentTargetSchema,
  mode: z.string().optional(),
  projectId: z.string().optional(),
  resource: extensionResourceRefSchema.optional(),
});

export const extensionRendererContextSchema = z.object({
  rendererId: z.string(),
  pageParams: z.record(z.string(), pageParamValueSchema).optional(),
  projectId: z.string().optional(),
  modeId: z.string().optional(),
  resource: extensionResourceRefSchema.optional(),
  invocation: z.object({ placement: z.enum(["visible", "background"]) }).optional(),
});

export const commandExecuteRequestSchema = z.object({
  projectId: z.string().min(1),
  workspaceId: z.string().optional(),
  params: jsonObjectSchema.optional(),
  resource: extensionResourceRefSchema.optional(),
  attachment: extensionAttachmentInvocationSchema.optional(),
  slot: extensionSlotInvocationSchema.optional(),
  source: commandSourceSchema.optional(),
  requireReadOnly: z.literal(true).optional(),
  ownerConfirmed: z.literal(true).optional(),
  metadata: jsonObjectSchema.optional(),
});

export const commandExecuteBodySchema = z.object({
  workspaceId: z.string().optional(),
  params: jsonObjectSchema.optional(),
  resource: extensionResourceRefSchema.optional(),
  attachment: extensionAttachmentInvocationSchema.optional(),
  slot: extensionSlotInvocationSchema.optional(),
  source: commandSourceSchema.optional(),
  requireReadOnly: z.literal(true).optional(),
  ownerConfirmed: z.literal(true).optional(),
  metadata: jsonObjectSchema.optional(),
});

export const dispatchExtensionEventBodySchema = z
  .object({
    eventId: z.string().min(1),
    payload: jsonObjectSchema,
  })
  .strict();

export { validatedCommandOutcomeSchema };

const responseNavigationTargetSchema: z.ZodType<NavigationTarget> = navigationTargetSchema;
/** @deprecated Use validatedCommandOutcomeSchema. */
export const commandOutcomeSchema = z.object({
  ok: z.boolean(),
  status: z.enum(["success", "rejected", "error"]),
  value: z.unknown().optional(),
  navigationRequests: z.array(responseNavigationTargetSchema).optional(),
  code: z.string().optional(),
  reason: z.string().optional(),
  data: jsonObjectSchema.optional(),
  error: z.object({ name: z.string().optional(), message: z.string(), stack: z.string().optional() }).optional(),
  notices: z
    .array(
      z.object({
        type: z.enum(["info", "success", "warning", "error"]),
        title: z.string().optional(),
        message: z.string(),
        metadata: jsonObjectSchema.optional(),
      }),
    )
    .optional(),
  diagnostics: z
    .array(
      z.object({
        code: z.string(),
        message: z.string(),
        severity: z.enum(["info", "warning", "error"]),
        extensionId: z.string().optional(),
        commandId: z.string().optional(),
        metadata: jsonObjectSchema.optional(),
      }),
    )
    .optional(),
});

const responseFields = {
  commandId: z.string(),
  extensionId: z.string(),
  eventIds: z.array(z.string()).optional(),
  events: z.array(queryChangeEnvelopeSchema.extend({ id: z.string() })).optional(),
};
/** @deprecated Use commandExecutionResultSchema. */
export const commandExecuteResponseSchema = z.object({
  ...responseFields,
  outcome: commandOutcomeSchema,
});
export const createCommandExecutionResultSchema = (jsonValue: z.ZodType<JsonValue>) =>
  z.object({ ...responseFields, outcome: createCommandOutcomeSchema(jsonValue) });

export const commandExecutionResultSchema = createCommandExecutionResultSchema(z.json());

export type CommandExecuteRequest = z.infer<typeof commandExecuteRequestSchema>;
export type CommandExecuteBody = z.infer<typeof commandExecuteBodySchema>;
/** @deprecated Use CommandExecutionResult. */
export type CommandExecuteResponse = z.infer<typeof commandExecuteResponseSchema>;
export type CommandExecutionResult = z.infer<typeof commandExecutionResultSchema>;
export type ExtensionRendererContext = z.infer<typeof extensionRendererContextSchema>;
export type DispatchExtensionEventInput = {
  eventId: string;
  payload: Struct;
};
