import type { CreateWorkspaceCommandParams } from "@pstdio/sdk/extensions";
import { getApiClient } from "@/lib/api";

interface CreateDashboardWorkspaceInput extends CreateWorkspaceCommandParams {
  projectId: string;
  providerId: string;
  params?: Record<string, import("@pstdio/sdk/extensions").JsonValue>;
}

export const createDashboardWorkspace = (input: CreateDashboardWorkspaceInput) =>
  getApiClient().workspaces.create(input.projectId, {
    providerId: input.providerId,
    params: input.params,
    anchors: input.anchors,
    shorthandBase: input.shorthand_base,
  });
