import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { ExtensionSessionsApi, InvocationAuthority } from "pst-api-contracts/extension-kernel";
import type { ExtensionsRouteDeps } from "../deps";

export const createSessionActions = (input: {
  events: ExtensionsRouteDeps["activityEventsService"];
  projectId: string;
  extensionId: string;
  signal?: AbortSignal;
  authority?: InvocationAuthority;
}): NonNullable<ExtensionSessionsApi["actions"]> => {
  const { events, projectId, signal, authority } = input;
  const extensionId = canonicalExtensionId(input.extensionId);
  const subject = authority?.subject;
  const verified =
    authority?.projectId === projectId && subject?.kind === "session-request" && subject.deviceId === authority.deviceId
      ? { sessionId: subject.sessionId, requestId: subject.requestId }
      : undefined;
  return {
    async record({ kind, summary }) {
      signal?.throwIfAborted();
      if (!verified?.sessionId || !verified.requestId) throw new Error("A verified session request is required");
      if (typeof kind !== "string" || !kind.trim() || typeof summary !== "string" || !summary.trim())
        throw new Error("Session actions need a kind and summary");
      if (!("appendSessionEvent" in events)) throw new Error("Session log unavailable");
      events.appendSessionEvent({
        projectId,
        resourceId: verified.sessionId,
        resourceType: "session",
        eventType: "session_action",
        summary,
        payload: { kind, extensionId, requestId: verified.requestId },
      });
    },
    async recent(sessionId) {
      signal?.throwIfAborted();
      if (typeof sessionId !== "string" || !sessionId) throw new Error("Session ID required");
      if (!("recentSessionActions" in events)) throw new Error("Session log unavailable");
      return events.recentSessionActions(projectId, sessionId);
    },
  };
};
