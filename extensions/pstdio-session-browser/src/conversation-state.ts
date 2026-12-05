import type { PendingQueuedFollowUpsResponse } from "@pstdio/sdk/api";
import type { ChatQueuedRequest, SessionMessage } from "@pstdio/sdk/extensions";

const steeringReason = (
  remote: boolean,
  queue: PendingQueuedFollowUpsResponse | undefined,
  requestReason?: string | null,
) => {
  if (remote) return "Live steering is unavailable on another device.";
  return queue?.steeringAvailable ? requestReason : queue?.steeringUnavailableReason;
};

// Queue presentation uses the same canonical messages; accepted steering belongs to the transcript.
export const conversationState = (
  sessionId: string,
  input: SessionMessage[],
  queue?: PendingQueuedFollowUpsResponse,
  harnessId?: string | null,
  remote = false,
) => {
  const prefix = `queued-prompt-${sessionId}-`;
  const messages = input.filter((message) => !message.id.startsWith(prefix));
  const incompleteDeliveries = new Set<string>();
  const queuedFollowUps: ChatQueuedRequest[] = [];
  for (const message of input) {
    if (!message.id.startsWith(prefix)) continue;
    const position = Number(message.id.slice(prefix.length));
    const request = queue?.requests.find((entry) => entry.queuePosition === position);
    if (request?.steeringDelivery) {
      const deliveryId = request.steeringDelivery.id;
      const echoes = messages.filter((message) => message.id === deliveryId && message.role === "user");
      const fileIds = new Set(echoes[0]?.parts.flatMap((part) => (part.type === "file" ? [part.fileId] : [])));
      if (echoes.length === 1 && request.attachments.every(({ file_id }) => fileIds.has(file_id))) continue;
      if (echoes.length) incompleteDeliveries.add(deliveryId);
    }
    queuedFollowUps.push({
      id: message.id,
      position,
      revision: request?.revision,
      prompt: message.parts
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n"),
      activeRunStartedAt: queue?.activeRunStartedAt,
      values:
        harnessId && request
          ? { harness: { harnessId, ...(request.model ? { model: request.model } : {}), params: request.params } }
          : undefined,
      model: request?.model,
      params: request?.params,
      steeringDelivery: request?.steeringDelivery,
      steeringUnavailableReason: steeringReason(remote, queue, request?.steeringUnavailableReason),
      attachments: message.parts
        .filter((part) => part.type === "file")
        .map((part) => ({
          id: part.fileId ?? part.url,
          name: part.filename ?? "Attachment",
          url: part.url,
          mediaType: part.mediaType,
          size: part.size,
        })),
    });
  }
  return {
    messages: messages.filter((message) => !incompleteDeliveries.has(message.id)),
    queuedFollowUps,
    queueReadOnly: !queue || Boolean(queue.readOnly),
    queueSteeringUnavailableReason: steeringReason(remote, queue) ?? null,
  };
};
