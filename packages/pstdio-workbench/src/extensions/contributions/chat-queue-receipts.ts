import type { ChatQueuedRequest, ChatRendererAction } from "@pstdio/sdk/extensions";
import { chatRendererActionResultSchema } from "pstdio-api-contracts";

type QueueAction = Extract<ChatRendererAction, { type: "queue" }>;
type QueueReceipt = (item: ChatQueuedRequest) => ChatQueuedRequest | undefined;
export const unchangedQueueAddress: QueueReceipt = (item) => item;

const contentKey = (item: ChatQueuedRequest) =>
  JSON.stringify([
    item.prompt,
    item.model ?? null,
    Object.entries(item.params ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    (item.attachments ?? []).map((file) => file.id),
  ]);

export const createQueueReceipt = (action: QueueAction, result: unknown, previous: QueueReceipt): QueueReceipt => {
  if (action.operation === "create" || action.operation === "move") return previous;
  const edited = action.operation === "combine" ? action.target : action.item;
  const savesRevision = action.operation === "combine" || action.operation === "update";
  // A move preserves the payload revision. An edit or combine can only change its revision
  // through the verified acknowledgement, never through an unrelated watch snapshot.
  const saved = savesRevision
    ? chatRendererActionResultSchema
        .safeParse(result)
        .data?.snapshot?.queuedFollowUps?.find((row) => row.position === edited?.position)
    : undefined;

  return (item) => {
    const address = previous(item);
    if (!address) return undefined;
    if (action.operation === "combine" && address.revision === action.item.revision) return undefined;
    if (address.revision !== edited?.revision) return address;
    if (!saved?.revision) return undefined;
    const { id, position, revision } = saved;
    return { ...address, id, position, revision };
  };
};

export const rebaseQueueAction = (action: QueueAction, queue: readonly ChatQueuedRequest[], receipt: QueueReceipt) => {
  if (action.operation === "create") return action;
  const resolve = (item: ChatQueuedRequest) => {
    const address = receipt(item);
    const saved = address?.revision && queue.find((row) => row.revision === address.revision);
    if (saved && contentKey(saved) === contentKey(item)) return saved;
    if (address && !queue.length && address.revision === item.revision) return item;
    throw new Error("The queue changed. Try again.");
  };
  const item = resolve(action.item);
  return {
    ...action,
    item: action.operation === "steer" ? { ...item, activeRunStartedAt: action.item.activeRunStartedAt } : item,
    ...(action.target ? { target: resolve(action.target) } : {}),
  };
};
