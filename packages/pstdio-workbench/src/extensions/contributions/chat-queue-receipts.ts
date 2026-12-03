import type { ChatQueuedRequest, ChatRendererAction } from "@pstdio/sdk/extensions";

type QueueAction = Extract<ChatRendererAction, { type: "queue" }>;
type QueueReceipt = (item: ChatQueuedRequest) => ChatQueuedRequest | undefined;
export const unchangedQueueAddress: QueueReceipt = (item) => item;

const sameAddress = (left: ChatQueuedRequest, right: ChatQueuedRequest) =>
  left.position === right.position && left.revision === right.revision;
const contentKey = (item: ChatQueuedRequest) =>
  JSON.stringify([
    item.prompt,
    item.model ?? null,
    Object.entries(item.params ?? {}).sort(([a], [b]) => a.localeCompare(b)),
    (item.attachments ?? []).map((file) => file.id),
  ]);
const contentCounts = (items: readonly ChatQueuedRequest[]) => {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = contentKey(item);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
};

const movedAddresses = (action: QueueAction, before: readonly ChatQueuedRequest[]) => {
  const rows = before.filter((item) => !item.steeringDelivery);
  const from = rows.findIndex((item) => sameAddress(item, action.item));
  const to = from + (action.direction === "up" ? -1 : 1) * (action.steps ?? 1);
  if (from < 0 || !rows[to]) return [];
  const order = [...rows];
  const [moved] = order.splice(from, 1);
  order.splice(to, 0, moved!);
  return rows.flatMap((slot, index) => {
    const item = order[index]!;
    return item !== slot ? [{ item, slot }] : [];
  });
};

const matchesObservedWrite = (
  action: QueueAction,
  before: readonly ChatQueuedRequest[],
  slots: ReadonlyMap<number | undefined, ChatQueuedRequest>,
  changedSlots: ReadonlySet<number | undefined>,
) => {
  const removed = action.operation === "combine" ? action.item.position : undefined;
  if (removed !== undefined && slots.has(removed)) return false;
  return before.every((row) => {
    if (row.position === removed || changedSlots.has(row.position)) return true;
    const saved = slots.get(row.position);
    return saved && sameAddress(saved, row);
  });
};

export const createQueueReceipt = (
  action: QueueAction,
  before: readonly ChatQueuedRequest[],
  after: readonly ChatQueuedRequest[],
  previous: QueueReceipt,
): QueueReceipt => {
  if (action.operation === "create") return previous;
  if (action.operation === "remove" || action.operation === "steer")
    return (item) => {
      const address = previous(item);
      return address && !sameAddress(address, action.item) ? address : undefined;
    };
  const changed = action.operation === "combine" ? action.target : action.item;
  const keptAddress = changed ? [{ item: changed, slot: changed }] : [];
  const positions = action.operation === "move" ? movedAddresses(action, before) : keptAddress;
  const savedSlots = new Map(after.map((row) => [row.position, row]));
  const changedSlots = new Set(positions.map(({ slot }) => slot.position));
  const observedWrite = matchesObservedWrite(action, before, savedSlots, changedSlots);
  const beforeCounts = contentCounts(before);
  const afterCounts = contentCounts(after);
  const addresses = positions.map(({ item, slot }) => {
    const current = savedSlots.get(slot.position);
    if (!observedWrite || !current?.revision || current.revision === slot.revision) return { item };
    // Two equal requests cannot be distinguished after the host rewrites their revisions.
    const key = contentKey(current);
    if (afterCounts.get(key) !== 1) return { item };
    const unchanged = contentKey(item) === key;
    if (action.operation === "move" && !unchanged) return { item };
    if ((beforeCounts.get(key) ?? 0) !== Number(unchanged)) return { item };
    return { item, current };
  });

  return (item) => {
    const address = previous(item);
    if (!address) return undefined;
    if (action.operation === "combine" && sameAddress(address, action.item)) return undefined;
    const change = addresses.find(({ item }) => sameAddress(item, address));
    if (!change) return address;
    if (!change.current?.revision) return undefined;
    const { id, position, revision } = change.current;
    return { ...address, id, position, revision };
  };
};

export const rebaseQueueAction = (action: QueueAction, queue: readonly ChatQueuedRequest[], receipt: QueueReceipt) => {
  if (action.operation === "create") return action;
  const resolve = (item: ChatQueuedRequest) => {
    const address = receipt(item);
    const saved = address && queue.find((row) => sameAddress(row, address));
    if (saved && contentKey(saved) === contentKey(item)) return saved;
    if (address && !queue.length && sameAddress(address, item)) return item;
    throw new Error("The queue changed. Try again.");
  };
  const item = resolve(action.item);
  return {
    ...action,
    item: action.operation === "steer" ? { ...item, activeRunStartedAt: action.item.activeRunStartedAt } : item,
    ...(action.target ? { target: resolve(action.target) } : {}),
  };
};
