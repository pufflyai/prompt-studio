import { createHash } from "node:crypto";

export const previewPath = (workspaceId: string, name: string) => `/v1/workspaces/${workspaceId}/previews/${name}`;

// A public selector for a particular enrollment and live workspace. It conveys no authority.
export function previewReference(enrollment: string, path: string, deadline: number) {
  return createHash("sha256")
    .update(JSON.stringify([enrollment, path, deadline]))
    .digest("base64url");
}
