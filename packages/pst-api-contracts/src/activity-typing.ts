import { z } from "zod";

export const activityTypingSchema = z.strictObject({
  participantId: z.uuid(),
  thread: z.string().min(1).max(256).nullable(),
  active: z.boolean(),
});
const namedTyping = activityTypingSchema.extend({ name: z.string().max(64) });
// Only the receiving host knows the authenticated relay sender. Null identifies local traffic.
export const activityTypingEventSchema = namedTyping.extend({ deviceId: z.string().min(1).nullable() });
export const activityTypingFrameSchema = z.strictObject({
  kind: z.literal("activity-typing"),
  scope: z.string().regex(/^[a-f0-9]{64}$/),
  event: namedTyping,
});
export type ActivityTyping = z.infer<typeof activityTypingSchema>;
export type ActivityTypingEvent = z.infer<typeof activityTypingEventSchema>;
export type ActivityTypingFrame = z.infer<typeof activityTypingFrameSchema>;
