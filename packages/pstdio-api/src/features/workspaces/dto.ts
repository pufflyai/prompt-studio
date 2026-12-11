import { z } from "@hono/zod-openapi";
import {
  createWorkspaceInputSchema,
  extensionWorkspaceCreateInputSchema,
  extensionWorkspaceFields,
  moveWorkspaceEntryInputSchema,
  renameWorkspaceInputSchema,
  workspaceEntryMoveInputSchema,
  workspaceFileContentSchema,
  workspaceFileEntrySchema,
  workspaceFilesResponseSchema,
  workspaceListItemSchema,
  workspaceSchema,
  writeWorkspaceFileInputSchema,
} from "pstdio-api-contracts";

export const workspaceResponseSchema = workspaceSchema.extend(extensionWorkspaceFields);
export const workspaceListItemResponseSchema = workspaceListItemSchema.extend(extensionWorkspaceFields);
export const createWorkspaceBodySchema = z.union([
  createWorkspaceInputSchema.strict(),
  extensionWorkspaceCreateInputSchema.strict().transform((input) => ({
    id: input.id,
    project_id: input.projectId,
    device_id: input.deviceId,
    provider_id: input.providerId,
    shorthand_base: input.shorthandBase,
    params: input.params,
    anchors: input.anchors,
  })),
]);
export const renameWorkspaceBodySchema = renameWorkspaceInputSchema.strict();
export const listWorkspaceFilesQuerySchema = z
  .object({
    path: z.string().optional(),
    query: z.string().trim().min(1).optional(),
    limit: z.coerce.number().int().positive().max(500).optional(),
  })
  .strict();
export const workspaceFilePathQuerySchema = z.object({ path: z.string().min(1) }).strict();
export const writeWorkspaceFileBodySchema = writeWorkspaceFileInputSchema.strict();
export const moveWorkspaceEntryBodySchema = z.union([
  moveWorkspaceEntryInputSchema.strict(),
  workspaceEntryMoveInputSchema.strict().transform(({ destinationPath }) => ({ destination_path: destinationPath })),
]);
export { workspaceFileContentSchema, workspaceFileEntrySchema, workspaceFilesResponseSchema };

export const uploadStartupLogBodySchema = z.object({ content_base64: z.string() }).strict();
export const notFoundResponseSchema = z.object({ error: z.string() });
