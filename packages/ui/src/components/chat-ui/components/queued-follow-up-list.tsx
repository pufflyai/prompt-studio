import { Box, useSlotRecipe } from "@chakra-ui/react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { Fragment, type ReactNode, useState } from "react";
import { ActionErrorSlot } from "@/components/primitives/action-error-slot";
import { AlertMessage } from "@/components/primitives/alert";
import { ReorderOverlay } from "@/components/primitives/drag-image";
import { reorderPreview } from "@/components/primitives/reorder-motion";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { queuedFollowUpRecipe } from "@/theme/recipes/queued-follow-up";
import type { QueuedFollowUp } from "./message-types";
import {
  type QueueDrop,
  QueueDropMeasurements,
  QueueSendNow,
  queueKeyboardCoordinates,
  resolveKeyboardQueueDropId,
} from "./queued-follow-up-drag";
import {
  type QueuedFollowUpMoveDirection,
  queuedFollowUpSettingsKey,
  resolveQueuedFollowUp,
} from "./queued-follow-up-list-state";
import { QueuedFollowUpRow } from "./queued-follow-up-row";

interface QueuedFollowUpListProps {
  items: QueuedFollowUp[];
  editingItemId?: string | null;
  itemKeys?: ReadonlyMap<string, string>;
  editor?: ReactNode;
  retainedEditor?: ReactNode;
  retainedEditorPosition?: number;
  dirtyItemIds?: string[];
  steeringUnavailableReason?: string | null;
  /** Show the queue without editing, removing, reordering or sending its requests. */
  readOnly?: boolean;
  onEdit?: (item: QueuedFollowUp) => void;
  onRemove?: (itemId: string, item: QueuedFollowUp) => void;
  onMove?: (
    itemId: string,
    direction: QueuedFollowUpMoveDirection,
    steps?: number,
    selection?: {
      source: QueuedFollowUp;
      items: QueuedFollowUp[];
      target?: QueuedFollowUp;
      placement?: "before" | "after";
    },
  ) => void | Promise<void>;
  onSteer?: (item: QueuedFollowUp) => void | Promise<void>;
  onCombine?: (source: QueuedFollowUp, target: QueuedFollowUp) => void | Promise<void>;
}
export const QueuedFollowUpList = (props: QueuedFollowUpListProps) => {
  const {
    items,
    editingItemId,
    itemKeys,
    editor,
    retainedEditor,
    retainedEditorPosition,
    dirtyItemIds = [],
    steeringUnavailableReason,
    readOnly = false,
    onEdit,
    onRemove,
    onMove,
    onSteer,
    onCombine,
  } = props;
  const styles = useSlotRecipe({ recipe: queuedFollowUpRecipe })();
  const [keyboardTarget, setKeyboardTarget] = useState<QueueDrop | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: (event, context) => queueKeyboardCoordinates(event, context, setKeyboardTarget),
    }),
  );
  const [source, setSource] = useState<QueuedFollowUp | null>(null);
  const [destination, setDestination] = useState<{ kind: string; item?: QueuedFollowUp } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [steering, setSteering] = useState(false);
  if (!items.length && !retainedEditor) return null;
  const retainedIndex = getRetainedEditorIndex(items, retainedEditorPosition);
  const currentSource = source ? resolveQueuedFollowUp(items, source) : undefined;
  const shift = reorderPreview(
    items,
    currentSource?.id,
    destination?.item && (destination.kind === "before" || destination.kind === "after")
      ? { id: destination.item.id, edge: destination.kind }
      : undefined,
  );
  const showAction =
    destination?.kind === "steer" || (destination?.kind === "combine" && destination.item?.id !== currentSource?.id);
  const steerReason =
    currentSource?.steeringUnavailableReason ??
    steeringUnavailableReason ??
    (currentSource && dirtyItemIds.includes(currentSource.id) ? "Update or Cancel this edit before sending." : null) ??
    (onSteer ? null : "This conversation cannot accept live input.");
  const showSendNow = Boolean(source && onSteer && !steeringUnavailableReason);
  const combineReason = (target: QueuedFollowUp) => {
    if (!currentSource || currentSource.id === target.id) return "Choose another request.";
    if (dirtyItemIds.includes(currentSource.id) || dirtyItemIds.includes(target.id))
      return "Update or Cancel the edits first.";
    if (queuedFollowUpSettingsKey(currentSource) !== queuedFollowUpSettingsKey(target))
      return "Model and thinking settings must match.";
    if (target.steeringDelivery) return "Delivery is still being confirmed.";
    return null;
  };
  const reorder = (selected: QueuedFollowUp, target: QueuedFollowUp, kind: string) => {
    const eligible = items.filter((item) => !item.sending && !item.steeringDelivery);
    const start = eligible.findIndex((item) => item.id === selected.id);
    const end = eligible.findIndex((item) => item.id === target.id);
    if (start < 0 || end < 0 || start === end) return;
    const insertion = end + (kind === "after" ? 1 : 0);
    const next = insertion - (start < insertion ? 1 : 0);
    if (next === start) return;
    return onMove?.(selected.id, next < start ? "up" : "down", Math.abs(next - start), {
      source: selected,
      items,
      target,
      placement: kind === "after" ? "after" : "before",
    });
  };
  const performDrop = (captured: QueuedFollowUp, target: QueueDrop) => {
    const selected = resolveQueuedFollowUp(items, captured);
    if (readOnly || !selected || selected.sending || selected.steeringDelivery) {
      setError("The queue changed. Try again.");
      return;
    }
    if (target.kind === "steer") {
      if (captured.activeRunStartedAt !== selected.activeRunStartedAt) {
        setError("The active response changed. Try again.");
        return;
      }
      if (!steerReason) return onSteer?.(selected);
      setError(steerReason);
      return;
    }
    const destination = resolveQueuedFollowUp(items, target.item);
    if (!destination) {
      setError("The queue changed. Try again.");
      return;
    }
    if (target.kind === "combine") {
      if (!combineReason(destination)) return onCombine?.(selected, destination);
      return;
    }
    return reorder(selected, destination, target.kind);
  };
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={(args) => {
        if (!args.pointerCoordinates && keyboardTarget) {
          const id = resolveKeyboardQueueDropId(items, keyboardTarget);
          return id ? [{ id }] : [];
        }
        const pointer = pointerWithin(args);
        return pointer.length ? pointer : rectIntersection(args);
      }}
      autoScroll
      onDragStart={(event) => {
        setKeyboardTarget(null);
        setSource(event.active.data.current?.item ?? null);
        setError(null);
      }}
      onDragOver={(event) =>
        setDestination((event.over?.data.current as { kind: string; item?: QueuedFollowUp }) ?? null)
      }
      onDragCancel={() => {
        setKeyboardTarget(null);
        setSource(null);
        setDestination(null);
      }}
      onDragEnd={(event) => {
        const selected = source;
        const target = keyboardTarget ?? (event.over?.data.current as QueueDrop | undefined);
        setKeyboardTarget(null);
        setSource(null);
        setDestination(null);
        if (!selected || !target || steering) return;
        const sendsNow = target.kind === "steer";
        if (sendsNow) setSteering(true);
        void Promise.resolve()
          .then(() => performDrop(selected, target))
          .catch((failure) =>
            setError(failure instanceof Error ? failure.message : "Could not change the queue. Saved input is kept."),
          )
          .finally(() => {
            if (sendsNow) setSteering(false);
          });
      }}
    >
      {source ? <QueueDropMeasurements order={items.map((item) => item.id).join("\n")} /> : null}
      <Box
        position="relative"
        css={styles.root}
        data-send-now-visible={showSendNow}
        data-read-only={readOnly || undefined}
        aria-busy={steering}
      >
        <QueueSendNow visible={showSendNow} targeted={destination?.kind === "steer"} reason={steerReason} />
        <ScrollArea maxH="queue-viewport" minH="0" viewportProps={{ maxH: "queue-viewport" }}>
          {items.map((item, index) => (
            <Fragment key={itemKeys?.get(item.id) ?? item.id}>
              {retainedEditor && index === retainedIndex ? <RetainedEditor>{retainedEditor}</RetainedEditor> : null}
              <QueuedFollowUpRow
                item={item}
                index={index}
                shift={shift(index)}
                lifted={!showAction && currentSource?.id === item.id}
                source={currentSource?.id === item.id}
                destination={destination?.item?.id === item.id ? destination.kind : undefined}
                unavailableReason={destination?.kind === "combine" ? combineReason(item) : null}
                editing={editingItemId === item.id}
                editor={editingItemId === item.id ? editor : undefined}
                readOnly={readOnly}
                onEdit={onEdit}
                onRemove={onRemove}
              />
            </Fragment>
          ))}
          {retainedEditor && retainedIndex === items.length ? <RetainedEditor>{retainedEditor}</RetainedEditor> : null}
        </ScrollArea>
        {error ? (
          <ActionErrorSlot edge="above">
            <AlertMessage compact status="error" title={error} onClose={() => setError(null)} />
          </ActionErrorSlot>
        ) : null}
      </Box>
      <ReorderOverlay hidden={showAction} />
    </DndContext>
  );
};

const getRetainedEditorIndex = (items: QueuedFollowUp[], position = Number.POSITIVE_INFINITY) => {
  const index = items.findIndex((item) => (item.position ?? Number.POSITIVE_INFINITY) > position);
  return index < 0 ? items.length : index;
};

const RetainedEditor = (props: { children: ReactNode }) => {
  const { children } = props;
  const styles = useSlotRecipe({ recipe: queuedFollowUpRecipe })();
  return (
    <Box css={styles.row}>
      <Box flex="1" minW="0">
        {children}
      </Box>
    </Box>
  );
};
