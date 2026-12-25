import { z } from "zod";
import { nativeDocumentTargetSchema, nativeFileContentSchema, textSourceTargetSchema } from "./native-document-schemas";

export const editorSignatureSchema = z.strictObject({
  body: z.string().min(1),
  mac: z.string().regex(/^[0-9a-f]{64}$/),
});
const recovery = {
  recordResume: z.string().min(1).optional(),
  generation: z.string().min(1).optional(),
  sourceState: z.base64().optional(),
  pendingUpdate: z.base64().optional(),
};
export const nativeDocumentOpenSchema = z
  .union([nativeDocumentTargetSchema.extend(recovery), textSourceTargetSchema.extend(recovery)])
  .refine((value) => value.pendingUpdate === undefined || value.sourceState !== undefined, {
    message: "Pending editor frames need their original history",
  });
export const nativeDocumentFrameSchema = z.strictObject({ roomId: z.uuid(), update: z.base64() });
export const nativeDocumentSnapshotSchema = z.object({
  recordEditor: z
    .strictObject({
      writerId: z.int().min(2 ** 32),
      resume: z.string().min(1),
      family: editorSignatureSchema,
      exposure: editorSignatureSchema,
    })
    .optional(),
  revision: z.number().int().nonnegative().optional(),
  state: z.base64(),
  seedId: z.string(),
  sourceSeedId: z.string(),
  generation: z.string().min(1).optional(),
  sourceState: z.base64().optional(),
});
export const nativeDocumentJoinedSchema = nativeDocumentSnapshotSchema.extend({
  roomId: z.uuid(),
  documentKey: z.string(),
  content: nativeFileContentSchema,
});
export type NativeDocumentSnapshot = z.infer<typeof nativeDocumentSnapshotSchema>;
export type NativeDocumentJoined = z.infer<typeof nativeDocumentJoinedSchema>;
