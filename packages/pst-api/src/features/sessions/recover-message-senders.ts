import type { SessionMessage } from "pstdio-api-contracts";
import type { PendingQueueEntry } from "./session-scheduler-internals";
import { deliveryRequestPosition, submittedMessageSender } from "./submitted-message-identity";

type SenderEntry = Pick<
  PendingQueueEntry,
  "session_id" | "queue_position" | "prompt" | "sender_json" | "steering_delivery_json"
>;

// Native text, timestamps and turn positions do not identify a submitted request.
// Steering supplies an exact persisted delivery ID. Ordinary dispatch can use a native request marker.
export const recoverMessageSenders = (messages: SessionMessage[], entries: SenderEntry[]) => {
  const result = [...messages];
  for (const entry of entries) {
    if (!entry.sender_json) continue;
    const sender = submittedMessageSender({
      sessionId: entry.session_id,
      submittedQueuePosition: deliveryRequestPosition(entry),
      sender: entry.sender_json,
    });
    const candidates = result.flatMap((message, index) => {
      if (message.role !== "user") return [];
      if (entry.steering_delivery_json) return entry.steering_delivery_json.id === message.id ? [index] : [];
      return sender?.requestId && message.harnessRequestId === sender.requestId ? [index] : [];
    });
    if (candidates.length !== 1) continue;
    const index = candidates[0];
    if (result[index].sender) continue;
    result[index] = { ...result[index], sender };
  }
  return result;
};
