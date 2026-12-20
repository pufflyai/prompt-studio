import type { ChatQueuedRequest, ChatRendererAction } from "@pstdio/sdk/extensions";
import { chatRendererActionResultSchema } from "pstdio-api-contracts";

type QueueAction = Extract<ChatRendererAction, { type: "queue" }>;
type QueueReceipt = (item: ChatQueuedRequest) => ChatQueuedRequest | undefined;
export const unchangedQueueAddress: QueueReceipt = (item) => item;

const sameAddress = (left: ChatQueuedRequest, right?: ChatQueuedRequest) =>
  right !== undefined && left.id === right.id && left.revision === right.revision;

const uniqueRevision = (queue: readonly ChatQueuedRequest[], revision: string) => {
  const [matching, duplicate] = queue.filter((row) => row.revision === revision);
  return duplicate ? undefined : matching;
};

const contentKey = (item: ChatQueuedRequest, compareParams = true) =>
  JSON.stringify([
    item.prompt,
    item.model ?? null,
    compareParams ? Object.entries(item.params ?? {}).sort(([a], [b]) => a.localeCompare(b)) : [],
    (item.attachments ?? []).map((file) => file.id),
  ]);

export const createQueueReceipt = (
  action: QueueAction,
  result: unknown,
  previous: QueueReceipt,
  before: readonly ChatQueuedRequest[],
): QueueReceipt => {
  if (action.operation === "create") return previous;
  const queue = chatRendererActionResultSchema.safeParse(result).data?.snapshot?.queuedFollowUps;
  if (action.operation === "move") {
    if (!queue) return previous;
    return (item) => {
      const address = previous(item);
      if (!address?.revision) return address;
      return uniqueRevision(queue, address.revision) ?? address;
    };
  }
  const edited = action.operation === "combine" ? action.target : action.item;
  const savesRevision = action.operation === "combine" || action.operation === "update";
  // A move preserves the payload revision. An edit or combine can only change its revision
  // through the verified acknowledgement, never through an unrelated watch snapshot.
  const saved = savesRevision ? queue?.find((row) => row.position === edited?.position) : undefined;
  const isEdited = (address: ChatQueuedRequest, captured?: ChatQueuedRequest) =>
    sameAddress(address, captured) ||
    Boolean(address.revision && captured && sameAddress(captured, uniqueRevision(before, address.revision)));

  return (item) => {
    const address = previous(item);
    if (!address) return undefined;
    if (action.operation === "combine" && isEdited(address, action.item)) return undefined;
    if (!isEdited(address, edited)) return address;
    if (!saved?.revision) return undefined;
    return saved;
  };
};

export const rebaseQueueAction = (action: QueueAction, queue: readonly ChatQueuedRequest[], receipt: QueueReceipt) => {
  if (action.operation === "create") return action;
  const resolve = (item: ChatQueuedRequest) => {
    const address = receipt(item);
    const visible = address?.revision
      ? (queue.find((row) => sameAddress(row, address)) ?? uniqueRevision(queue, address.revision))
      : undefined;
    // An intervening watch can be newer than the start of the write yet precede its acknowledgement.
    // The unacknowledged address preserves the captured object. A receipt supplies the server's row.
    const acknowledged = address?.revision && address !== item;
    const saved = acknowledged && (!visible || visible.position !== address.position) ? address : visible;
    // Reordering an acknowledged row is independent of model defaults filled in during its save.
    const compareParams = !(acknowledged && address.revision !== item.revision && action.operation === "move");
    if (saved && contentKey(saved, compareParams) === contentKey(item, compareParams)) return saved;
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
