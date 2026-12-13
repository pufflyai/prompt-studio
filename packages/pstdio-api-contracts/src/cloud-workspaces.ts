import { z } from "zod";

const workspaceSessionSchema = z.strictObject({
  managerOrigin: z.url(),
  accountId: z.string().min(1),
  deviceId: z.string().min(1),
  generation: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
});

export type CloudWorkspaceSession = z.infer<typeof workspaceSessionSchema>;

export const cloudWorkspaceRequestSchema = z.strictObject({
  expected: workspaceSessionSchema,
  method: z.enum(["GET", "POST", "DELETE"]),
  path: z
    .string()
    .max(4096)
    .regex(/^\/v1\/(?:workspaces|templates)(?:[/?]|$)/),
  body: z.unknown().optional(),
  idempotencyKey: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,200}$/)
    .optional(),
});

export type CloudWorkspaceRequest = z.infer<typeof cloudWorkspaceRequestSchema>;
export interface CloudWorkspaceResponse {
  status: number;
  body?: unknown;
}
