import type { ChatRendererAction, ExtensionSessionsApi } from "@pstdio/sdk/extensions";
import { selectedHarness } from "./selection";

type QueueAction = Extract<ChatRendererAction, { type: "queue" }> & { placement?: "before" | "after" };
type QueueApi = Partial<
  Pick<
    ExtensionSessionsApi,
    | "updateQueuedFollowUp"
    | "followup"
    | "removeQueuedFollowUp"
    | "moveQueuedFollowUp"
    | "getQueuedFollowUps"
    | "combineQueuedFollowUps"
    | "steerQueuedFollowUp"
  >
>;
const moveQueuedRequest = async (
  sessions: QueueApi,
  sessionId: string,
  action: QueueAction,
  position: number,
  revision: string,
) => {
  if (!action.target || !action.placement) {
    await sessions.moveQueuedFollowUp!(sessionId, position, {
      direction: action.direction!,
      steps: action.steps,
      expectedRevision: revision,
    });
    return;
  }
  const snapshot = await sessions.getQueuedFollowUps!(sessionId);
  const entries = snapshot.requests.filter((entry) => !entry.steeringDelivery);
  const find = (item: QueueAction["target"]) =>
    entries.findIndex((entry) => entry.queuePosition === item?.position && entry.revision === item.revision);
  const from = find(action.item);
  const target = find(action.target);
  if (snapshot.readOnly || from < 0 || target < 0 || from === target)
    throw new Error("The queue changed. Try moving the request again.");
  const insertion = target + Number(action.placement === "after");
  const destination = insertion - Number(from < insertion);
  if (destination === from) return;
  await sessions.moveQueuedFollowUp!(sessionId, position, {
    direction: destination < from ? "up" : "down",
    steps: Math.abs(destination - from),
    expectedRevision: revision,
    expectedOrder: entries.map(({ queuePosition, revision }) => ({ queuePosition, revision })),
  });
};

export const queueAction = async (sessions: QueueApi, sessionId: string, action: QueueAction) => {
  const position = action.item.position;
  const revision = action.item.revision;
  if (position === undefined || !revision) throw new Error("Refresh the selected queued request before editing.");
  const harness = selectedHarness(action.values) ?? selectedHarness(action.item.values ?? {});
  switch (action.operation) {
    case "update":
      return sessions.updateQueuedFollowUp!(sessionId, position, {
        prompt: action.prompt ?? action.item.prompt,
        expectedRevision: revision,
        model: harness ? (harness.model ?? null) : action.item.model,
        params: harness ? (harness.params ?? {}) : action.item.params,
        attachments: action.attachments.map((file) => ({ file_id: file.id })),
      });
    case "create":
      await sessions.followup!({
        sessionId,
        prompt: action.prompt ?? action.item.prompt,
        harness,
        attachments: action.attachments.map((file) => ({ file_id: file.id })),
      });
      break;
    case "remove":
      await sessions.removeQueuedFollowUp!(sessionId, position, revision);
      break;
    case "move":
      await moveQueuedRequest(sessions, sessionId, action, position, revision);
      break;
    case "combine":
      if (action.target?.position === undefined || !action.target.revision)
        throw new Error("Select the target queued request again.");
      return sessions.combineQueuedFollowUps!(sessionId, action.target.position, {
        sourcePosition: position,
        sourceRevision: revision,
        targetRevision: action.target.revision,
      });
    case "steer": {
      const runStartedAt = action.item.activeRunStartedAt;
      if (!runStartedAt) throw new Error("The active run changed. Refresh before steering.");
      const result = await sessions.steerQueuedFollowUp!(sessionId, position, {
        expectedRevision: revision,
        expectedRunStartedAt: runStartedAt,
      });
      if (result.status === "rejected") throw new Error(result.message);
      break;
    }
  }
};
