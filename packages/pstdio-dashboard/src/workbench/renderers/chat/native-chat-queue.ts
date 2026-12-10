import type { ChatDraft, ChatQueuedRequest, ChatRendererAction } from "@pstdio/sdk/extensions";
import type { ChatPanel, QueuedFollowUp } from "@pstdio/ui/chat-ui";
import type { ComponentProps } from "react";
import type { ChatActionPreview } from "../../extension-host/contributions/chat-action-operations";

/** Providers carry saved request settings under their own public control IDs. */
export const queuedChatDraft = (
  draft: ChatDraft,
  item: ChatQueuedRequest,
): Pick<ChatDraft, "values" | "attachments"> => ({
  values: { ...draft.values, ...item.values },
  attachments: item.attachments ?? [],
});

export const findQueuedChatRequest = (items: ChatQueuedRequest[] | undefined, id: string) => {
  const item = items?.find((candidate) => candidate.id === id);
  if (!item) throw new Error("The queued request is no longer available.");
  return item;
};

export const resolveQueuedChatUpdate = (items: ChatQueuedRequest[] | undefined, captured: ChatQueuedRequest) => {
  if (!captured.revision) return captured;
  const [current, duplicate] = items?.filter((item) => item.revision === captured.revision) ?? [];
  return current && !duplicate && current.id !== captured.id
    ? { ...captured, id: current.id, position: current.position }
    : captured;
};

type QueueAction = Extract<ChatRendererAction, { type: "queue" }>;
export type NativeQueueMutation = (
  operation: QueueAction["operation"],
  item: ChatQueuedRequest,
  extra?: Pick<QueueAction, "prompt" | "direction" | "steps" | "target" | "placement">,
) => Promise<void>;

export const queuedChatGestures = (
  items: ChatQueuedRequest[] | undefined,
  mutate: NativeQueueMutation,
  report: (error: unknown) => void,
): Pick<
  ComponentProps<typeof ChatPanel>,
  "onQueuedFollowUpRemove" | "onQueuedFollowUpMove" | "onQueuedFollowUpCombine" | "onQueuedFollowUpSteer"
> => {
  const run = (work: () => Promise<unknown>) => void Promise.resolve().then(work).catch(report);
  const find = (id: string) => findQueuedChatRequest(items, id);
  return {
    onQueuedFollowUpRemove: (id, item) => run(() => mutate("remove", item ?? find(id))),
    onQueuedFollowUpMove: (id, direction, steps, selection) =>
      run(() =>
        mutate("move", selection?.source ?? find(id), {
          direction,
          steps,
          target: selection?.target,
          placement: selection?.placement,
        }),
      ),
    onQueuedFollowUpCombine: (source, target) => mutate("combine", source, { target }),
    onQueuedFollowUpSteer: (item) => mutate("steer", item),
  };
};

const projectQueueCombine = (
  items: QueuedFollowUp[],
  sourceIndex: number,
  target: Extract<ChatRendererAction, { type: "queue" }>["target"],
) => {
  if (!target?.revision) return items;
  const targetIndex = items.findIndex((item) => item.id === target.id && item.revision === target.revision);
  if (targetIndex < 0 || targetIndex === sourceIndex) return items;
  const source = items[sourceIndex]!;
  const destination = items[targetIndex]!;
  // The server keeps the target's slot and combines prompts in queue order.
  const prompt = (sourceIndex < targetIndex ? [source.prompt, destination.prompt] : [destination.prompt, source.prompt])
    .filter(Boolean)
    .join("\n\n");
  const attachments = [
    ...new Map(
      [...(destination.attachments ?? []), ...(source.attachments ?? [])].map((file) => [file.id, file]),
    ).values(),
  ];
  return items
    .map((item, index) => (index === targetIndex ? { ...item, prompt, attachments } : item))
    .filter((_item, index) => index !== sourceIndex);
};

const moveDestination = (items: QueuedFollowUp[], source: number, action: QueueAction) => {
  if (!action.target || !action.placement) return source + (action.direction === "up" ? -1 : 1) * (action.steps ?? 1);
  const target = items.findIndex((item) => item.id === action.target?.id && item.revision === action.target.revision);
  if (target < 0) return source;
  const insertion = target + Number(action.placement === "after");
  return insertion - Number(source < insertion);
};

const projectQueueUpdate = (item: QueuedFollowUp, action: QueueAction) => {
  const values = { ...action.item.values, ...action.values };
  const harness = values.harness;
  const settings =
    harness && typeof harness === "object" && !Array.isArray(harness) && "harnessId" in harness
      ? { model: harness.model ?? null, params: harness.params ?? {} }
      : {};
  return { ...item, ...settings, values, prompt: action.prompt ?? item.prompt, attachments: action.attachments };
};

const projectQueueChange = (items: QueuedFollowUp[], pending: ChatActionPreview) => {
  const action = pending.intent.action;
  if (action.type !== "queue" || pending.status === "unknown" || pending.status === "unconfirmed") return items;
  const index = items.findIndex((item) => item.id === action.item.id && item.revision === action.item.revision);
  if (index < 0 || !action.item.revision) return items;
  if (action.operation === "update")
    return items.map((item, offset) => (offset === index ? projectQueueUpdate(item, action) : item));
  if (action.operation === "combine") return projectQueueCombine(items, index, action.target);
  if (action.operation === "remove") return items.filter((_item, offset) => offset !== index);
  if (action.operation !== "move" || !action.direction) return items;
  const movable = (item: QueuedFollowUp) => !item.sending && !item.steeringDelivery;
  const reordered = items.filter(movable);
  if (reordered.some((item) => !item.revision)) return items;
  const from = reordered.indexOf(items[index]!);
  if (from < 0) return items;
  const destination = moveDestination(reordered, from, action);
  if (destination === from || !reordered[destination]) return items;
  const [moved] = reordered.splice(from, 1);
  reordered.splice(destination, 0, moved!);
  let slot = 0;
  return items.map((item) => (movable(item) ? reordered[slot++]! : item));
};

/** Show every queue change still running, in order, as if it had already succeeded. */
export const projectQueuedFollowUps = (items: QueuedFollowUp[], pending: readonly ChatActionPreview[] = []) =>
  pending.reduce(projectQueueChange, items);
