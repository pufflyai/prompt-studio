import { apiClient } from "@/features/api-client";

export const createWorkspace = async (input: {
  project_id: string;
  device_id?: string;
  provider_id: string;
  params?: Record<string, import("@pstdio/sdk/extensions").JsonValue>;
}) =>
  apiClient().workspaces.create(input.project_id, {
    providerId: input.provider_id,
    deviceId: input.device_id,
    params: input.params,
  });
