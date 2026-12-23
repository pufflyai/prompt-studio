import { z } from "zod";
import {
  combineQueuedFollowUpsInputSchema,
  moveQueuedFollowUpInputSchema,
  updateQueuedFollowUpInputSchema,
} from "./queued-follow-ups";
import {
  approvalInputSchema,
  sessionCreateRequestSchema,
  sessionFollowUpRequestSchema,
  sessionStarterSchema,
} from "./sessions";
import { workbenchOriginSchema } from "./workbench-context";
import { extensionWorkspaceCreateInputSchema } from "./workspaces";

const id = z.string().min(1);
const attachmentSchema = z.strictObject({
  fileId: z.string().uuid(),
  name: z.string().min(1),
  mimeType: z.string().nullable(),
  data: z.string(),
});
export type DeviceCommandAttachment = z.infer<typeof attachmentSchema>;
const commandSchema = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("session.create"),
    startedBy: sessionStarterSchema.optional(),
    input: sessionCreateRequestSchema.omit({ deviceId: true }).strict(),
    attachmentContents: z.array(attachmentSchema).optional(),
    workbenchOrigin: workbenchOriginSchema.optional(),
  }),
  z.strictObject({
    type: z.literal("session.followUp"),
    id,
    input: sessionFollowUpRequestSchema.strict(),
    attachmentContents: z.array(attachmentSchema).optional(),
    workbenchOrigin: workbenchOriginSchema.optional(),
  }),
  z.strictObject({ type: z.literal("session.queuedMessages"), id }),
  z.strictObject({ type: z.literal("workbench.context"), id: z.uuid() }),
  z.strictObject({ type: z.literal("session.queuedFollowUps"), id }),
  z.strictObject({
    type: z.literal("session.queueUpdate"),
    id,
    queuePosition: z.number().int().positive(),
    input: updateQueuedFollowUpInputSchema.strict(),
    attachmentContents: z.array(attachmentSchema).optional(),
  }),
  z.strictObject({
    type: z.literal("session.queueDelete"),
    id,
    queuePosition: z.number().int().positive(),
    expectedRevision: z.string().optional(),
  }),
  z.strictObject({
    type: z.literal("session.queueMove"),
    id,
    queuePosition: z.number().int().positive(),
    input: moveQueuedFollowUpInputSchema.strict(),
  }),
  z.strictObject({
    type: z.literal("session.queueCombine"),
    id,
    queuePosition: z.number().int().positive(),
    input: combineQueuedFollowUpsInputSchema.strict(),
  }),
  z.strictObject({ type: z.literal("session.approve"), id, input: approvalInputSchema.strict() }),
  z.strictObject({ type: z.literal("session.interrupt"), id }),
  /** @deprecated Device workspace limits retire in API 0.7. */
  z.strictObject({ type: z.literal("workspace.capacity") }),
  z.strictObject({
    type: z.literal("workspace.create"),
    input: extensionWorkspaceCreateInputSchema.omit({ deviceId: true }).strict(),
  }),
  z.strictObject({
    type: z.literal("workspace.listFiles"),
    id,
    path: z.string().optional(),
    query: z.string().optional(),
    limit: z.number().int().positive().max(500).optional(),
  }),
  z.strictObject({
    type: z.literal("workspace.readMedia"),
    id,
    path: z.string().min(1),
    offset: z.number().int().nonnegative().optional(),
    length: z
      .number()
      .int()
      .positive()
      .max(256 * 1024)
      .optional(),
  }),
  z.strictObject({ type: z.literal("workspace.readFile"), id, path: z.string().min(1) }),
  z.strictObject({ type: z.literal("workspace.diff"), id, mode: z.enum(["current", "fork_point"]).optional() }),
  z.strictObject({ type: z.literal("workspace.diffFiles"), id, mode: z.enum(["current", "fork_point"]).optional() }),
  z.strictObject({ type: z.literal("workspace.diffSummary"), id, mode: z.enum(["current", "fork_point"]).optional() }),
  z.strictObject({
    type: z.literal("workspace.diffFile"),
    id,
    path: z.string(),
    mode: z.enum(["current", "fork_point"]).optional(),
  }),
]);
/** The workspace.capacity command is deprecated and will be removed in API 0.7. */
export type DeviceCommand =
  | Exclude<z.infer<typeof commandSchema>, { type: "workspace.capacity" }>
  | {
      /** @deprecated Device workspace limits retire in API 0.7. */
      type: "workspace.capacity";
    };
export const deviceCommandSchema: z.ZodType<DeviceCommand> = commandSchema;
export const deviceCommandResultSchema = z.strictObject({
  status: z.number().int().min(200).max(599),
  body: z.unknown(),
});
