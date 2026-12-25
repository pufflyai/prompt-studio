import { collectPages } from "@pstdio/sdk/client";
import { apiClient } from "@/features/api-client";

export const listWorkspaces = async (projectId: string) =>
  collectPages((page) => apiClient().workspaces.query(projectId, page));
