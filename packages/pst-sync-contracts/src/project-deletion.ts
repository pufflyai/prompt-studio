import { z } from "zod";
import { identitySchema } from "./wire";

export const projectDeletionServicePath = "/internal/v1/project-deletions";

const projectDeletionIdentitySchema = z.strictObject({
  accountId: identitySchema,
  workbenchId: identitySchema,
  operationId: identitySchema,
});
export const projectDeletionJobSchema = projectDeletionIdentitySchema.extend({ delivery: z.int().positive() });
export const projectDeletionJobsSchema = z.array(projectDeletionJobSchema);
export type ProjectDeletionJob = z.infer<typeof projectDeletionJobSchema>;

// Only the trusted relay can attest that its durable barrier is in place and all owned content is gone.
export const projectDeletionAcknowledgementSchema = z.discriminatedUnion("result", [
  projectDeletionJobSchema.extend({ result: z.literal("needs-attention") }),
  projectDeletionIdentitySchema.extend({ result: z.literal("purged"), writeBarrier: z.literal(true) }),
]);
export type ProjectDeletionAcknowledgement = z.infer<typeof projectDeletionAcknowledgementSchema>;

// The relay keeps a moved project's data and only changes which account it belongs to.
export const projectMoveServicePath = "/internal/v1/project-moves";
export const projectMoveJobSchema = z.strictObject({
  operationId: identitySchema,
  workbenchId: identitySchema,
  fromAccountId: identitySchema,
  toAccountId: identitySchema,
});
export const projectMoveJobsSchema = z.array(projectMoveJobSchema);
export type ProjectMoveJob = z.infer<typeof projectMoveJobSchema>;

/** The relay asks before it moves the data, and reports when it has. */
export const projectMoveStepSchema = z.strictObject({ operationId: identitySchema, step: z.enum(["start", "finish"]) });
/** Not accepted: the move was cancelled or is no longer allowed, so the data stays where it is. */
export const projectMoveStepResultSchema = z.strictObject({ accepted: z.boolean() });

/** `moving`: the project still syncs in its old place. Ask again until the relay has moved it. */
export const projectMoveSchema = z.strictObject({ state: z.enum(["moved", "moving"]) });
export type ProjectMove = z.infer<typeof projectMoveSchema>;

export const startProjectDeletionSchema = z.strictObject({ confirm: z.literal(true) });

export const projectDeletionStatusSchema = projectDeletionIdentitySchema.omit({ accountId: true }).extend({
  startedAt: z.iso.datetime(),
  state: z.enum(["deleting", "needs-attention", "completed"]),
  completedAt: z.iso.datetime().nullable(),
});
export type ProjectDeletionStatus = z.infer<typeof projectDeletionStatusSchema>;
