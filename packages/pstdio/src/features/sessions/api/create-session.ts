import type { SessionAttachmentRef } from "@pstdio/sdk/api";
import { apiClient } from "@/features/api-client";

export const createSession = async (input: {
  project_id: string;
  device_id?: string;
  title: string;
  prompt?: string;
  agent?: string;
  attachments?: SessionAttachmentRef[];
  workspace_id?: string;
  model?: string;
  original_session_id?: string;
}) =>
  apiClient().sessions.create(input.project_id, {
    title: input.title,
    deviceId: input.device_id,
    workspaceId: input.workspace_id,
    originalSessionId: input.original_session_id,
    prompt: input.prompt,
    agent: input.agent,
    attachments: input.attachments?.map(({ file_id }) => ({ fileId: file_id })),
    model: input.model,
    ...(process.env.PSTDIO_SESSION_ID
      ? { source: { type: "session" as const, id: process.env.PSTDIO_SESSION_ID } }
      : {}),
  });
