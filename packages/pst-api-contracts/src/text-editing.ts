import { z } from "zod";
import { nativeDocumentSelectionSchema, nativePresenceLimits } from "./native-document-presence";
import { nativeDocumentTargetSchema, nativeTextTargetSchema, textDocumentRefSchema } from "./native-document-schemas";
import { editorSignatureSchema } from "./native-document-transport";

export const textEditingErrorSchema = z.strictObject({
  code: z.enum([
    "capability_denied",
    "grant_invalid",
    "connection_expired",
    "connection_reset",
    "source_unavailable",
    "source_read_only",
    "source_retired",
    "source_changed",
    "missing_history",
    "recovery_required",
    "invalid_frame",
    "projection_failed",
    "session_closed",
    "draft_active",
  ]),
  message: z.string(),
  retryable: z.boolean(),
  cancelledBarrierId: z.uuid().optional(),
});
const id = z.string().min(1);
const handle = { handle: id };
export const textOpenInputSchema = z.union([
  textDocumentRefSchema,
  z.strictObject({ grant: z.strictObject({ token: id }) }),
]);
export const textEditingRequestSchema = z.union([
  z.strictObject({ operation: z.literal("current") }),
  z.strictObject({ operation: z.literal("openSelected"), memberId: z.uuid() }),
  z.strictObject({ operation: z.enum(["register", "abandon"]), memberId: z.uuid() }),
  z.strictObject({
    operation: z.literal("open"),
    memberId: z.uuid(),
    input: textOpenInputSchema,
    recordResume: z.string().min(1).optional(),
    recordDraft: z.strictObject({ exposure: editorSignatureSchema, pendingBatches: z.int().nonnegative() }).optional(),
    sourceState: z.base64().optional(),
    generation: z.string().min(1).optional(),
    pendingUpdate: z.base64().optional(),
    sourceIdentity: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .optional(),
  }),
  z.strictObject({
    operation: z.literal("submit"),
    ...handle,
    sequence: z.number().int().positive(),
    update: z.base64(),
  }),
  z.strictObject({ operation: z.enum(["snapshot", "close"]), ...handle }),
  z.strictObject({ operation: z.literal("project"), ...handle, revision: z.number().int().nonnegative() }),
  z.strictObject({
    operation: z.literal("presence"),
    ...handle,
    selection: nativeDocumentSelectionSchema.refine(
      (selection) => JSON.stringify(selection).length <= nativePresenceLimits.bytes,
    ),
  }),
  z.strictObject({ operation: z.literal("closeReady"), ...handle, barrierId: z.uuid() }),
  z.strictObject({ operation: z.literal("closeReady"), memberId: z.uuid(), barrierId: z.uuid() }),
  z.strictObject({
    operation: z.literal("closeFailed"),
    memberId: z.uuid(),
    barrierId: z.uuid(),
    error: textEditingErrorSchema,
  }),
  z.strictObject({
    operation: z.literal("closeFailed"),
    ...handle,
    barrierId: z.uuid(),
    error: textEditingErrorSchema,
  }),
]);
export const textEditingConnectionSchema = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("agent"), target: nativeTextTargetSchema }),
  z
    .strictObject({
      kind: z.literal("placement"),
      viewId: id.optional(),
      target: nativeDocumentTargetSchema.optional(),
    })
    .refine((input) => input.viewId || input.target, "A text placement needs a view or selected file"),
]);
export type TextEditingConnectionInput = z.infer<typeof textEditingConnectionSchema>;
export const textEditingInitialMemberSchema = z.strictObject({ memberId: z.uuid(), active: z.boolean() });
export type TextEditingInitialMember = z.infer<typeof textEditingInitialMemberSchema>;
export interface TextEditingConnectionInfo {
  opened?: import("./extension-kernel/types/text-editing").TextEditingOpened;
  token: string;
}
