import { getApiClient } from "@/lib/api";
import type { NativeChatHostServices } from "@/workbench/public/extensions";

export const steerNativeChat: NonNullable<NativeChatHostServices["steer"]> = async (input) => {
  const sessions = getApiClient().sessions;
  const session = await sessions.get(input.sessionId).catch(() => {
    throw new Error("Could not check the active response before sending.");
  });
  const expectedRunStartedAt = session.last_request_started;
  if (!expectedRunStartedAt || Date.parse(expectedRunStartedAt) !== input.runStartedAt)
    throw new Error("The active response changed before the message was sent.");

  return sessions.steer(input.sessionId, {
    expectedRunStartedAt,
    prompt: input.text,
    attachments: input.attachments.map(({ id }) => ({ fileId: id })),
  });
};
