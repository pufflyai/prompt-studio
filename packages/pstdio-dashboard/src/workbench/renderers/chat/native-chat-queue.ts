import type { ChatDraft, ChatQueuedRequest, ChatRendererAction } from "@pstdio/sdk/extensions";
import type { ChatPanel, QueuedFollowUp } from "@pstdio/ui/chat-ui";
import { type ComponentProps, useState } from "react";
import type { ChatActionPreview } from "../../extension-host/contributions/chat-action-operations";
import { restoreReferenceSelections } from "../../shell/resource-links/composer-references";
import { editableReferenceText } from "../../shell/resource-links/message-references";

// Keep the submitted request available for mutations. Only its editor projection
// uses the authored text and occurrence-specific bindings.
const queuedReferences = new WeakMap<
  QueuedFollowUp,
  { original: QueuedFollowUp; projectId: string; selections: Record<string, string> }
>();
// The composer uses object identity to track queued edits. A transcript
// refresh must not make an unchanged request look like a replacement.
const displayed = new WeakMap<QueuedFollowUp, { projectId: string; item: QueuedFollowUp }>();
const showReferences = (item: QueuedFollowUp, projectId: string) => {
  if (!/\]\(pst(?:dio)?:\/\/extension-resource\//i.test(item.prompt)) return item;
  const cached = displayed.get(item);
  if (cached?.projectId === projectId) return cached.item;
  const { text, selections } = editableReferenceText(item.prompt, projectId);
  if (text === item.prompt) return item;
  const display = { ...item, prompt: text };
  displayed.set(item, { projectId, item: display });
  queuedReferences.set(display, { original: item, projectId, selections });
  return display;
};

/** Providers carry saved request settings under their own public control IDs. */
export const queuedChatDraft = (
  draft: Pick<ChatDraft, "values">,
  item: ChatQueuedRequest,
): Pick<ChatDraft, "values" | "attachments"> => ({
  values: { ...draft.values, ...item.values },
  attachments: item.attachments ?? [],
});

type QueueDraftEdit = {
  values: ChatDraft["values"];
  attachments: ChatDraft["attachments"];
  dirty?: boolean;
  referenceDraft?: object;
};

export const useNativeQueueEdits = (draft: Pick<ChatDraft, "values">) => {
  const [selection, setSelection] = useState<{ item: ChatQueuedRequest; editKey: string } | null>(null);
  const [edits, setEdits] = useState<Record<string, QueueDraftEdit>>({});
  const selected = selection?.item;
  const selectedKey = selection?.editKey;
  const clearSelectedEdit = () => {
    if (!selectedKey) return;
    setEdits((current) => {
      const { [selectedKey]: _discarded, ...rest } = current;
      return rest;
    });
  };
  const selectEdit = (item: ChatQueuedRequest | null, editKey?: string) => {
    if (!item) {
      setSelection(null);
      return;
    }
    const key = editKey ?? item.id;
    const linked = queuedReferences.get(item);
    const referenceDraft = {};
    if (linked) restoreReferenceSelections(referenceDraft, item.prompt, linked.projectId, linked.selections);
    setSelection({ item: linked?.original ?? item, editKey: key });
    setEdits((current) =>
      current[key] ? current : { ...current, [key]: { ...queuedChatDraft(draft, item), referenceDraft } },
    );
  };
  return { selected, selectedKey, edits, setEdits, selectEdit, clearSelectedEdit };
};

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

// Queue writes compare the captured payload against the server's receipt.
// Never rebase a display alias in place of its original Markdown.
const submittedItem = (item: QueuedFollowUp) => queuedReferences.get(item)?.original ?? item;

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
    onQueuedFollowUpRemove: (id, item) => run(() => mutate("remove", item ? submittedItem(item) : find(id))),
    onQueuedFollowUpMove: (id, direction, steps, selection) =>
      run(() =>
        mutate("move", selection ? submittedItem(selection.source) : find(id), {
          direction,
          steps,
          target: selection?.target && submittedItem(selection.target),
          placement: selection?.placement,
        }),
      ),
    onQueuedFollowUpCombine: (source, target) =>
      mutate("combine", submittedItem(source), { target: submittedItem(target) }),
    onQueuedFollowUpSteer: (item) => mutate("steer", submittedItem(item)),
  };
};

const findQueuedItemIndex = (
  items: QueuedFollowUp[],
  captured: Pick<ChatQueuedRequest, "id" | "revision">,
  allowMovedItem = true,
) => {
  const exact = items.findIndex((item) => item.id === captured.id && item.revision === captured.revision);
  if (exact >= 0 || !allowMovedItem || !captured.revision) return exact;
  const moved = items.findIndex((item) => item.revision === captured.revision);
  return items.some((item, index) => index !== moved && item.revision === captured.revision) ? -1 : moved;
};

const projectQueueCombine = (
  items: QueuedFollowUp[],
  sourceIndex: number,
  target: Extract<ChatRendererAction, { type: "queue" }>["target"],
) => {
  if (!target?.revision) return items;
  const targetIndex = findQueuedItemIndex(items, target);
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
  const target = findQueuedItemIndex(items, action.target);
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
  // A watch can reflect an earlier write before its receipt arrives. A revision can follow
  // a moved row when unique. A relative move without an anchor must not be applied twice.
  const allowMovedItem = action.operation !== "move" || Boolean(action.target && action.placement);
  const index = findQueuedItemIndex(items, action.item, allowMovedItem);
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
export const projectQueuedFollowUps = (
  items: QueuedFollowUp[],
  pending: readonly ChatActionPreview[] = [],
  projectId?: string,
) => {
  const projected = pending.reduce(projectQueueChange, items);
  if (!projectId) return projected;
  let result = projected;
  for (const [index, item] of projected.entries()) {
    const display = showReferences(item, projectId);
    if (display === item) continue;
    if (result === projected) result = projected.slice();
    result[index] = display;
  }
  return result;
};
