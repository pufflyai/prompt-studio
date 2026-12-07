import { Box, HStack, IconButton, Text, useSlotRecipe } from "@chakra-ui/react";
import { useDraggable } from "@dnd-kit/core";
import { GripVertical, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { DropIndicator } from "@/components/primitives/drop-indicator";
import { queuedFollowUpRecipe } from "@/theme/recipes/queued-follow-up";
import type { QueuedFollowUp } from "./message-types";
import { QueueDropZone } from "./queued-follow-up-drag";

interface QueuedFollowUpRowProps {
  item: QueuedFollowUp;
  index: number;
  editor?: ReactNode;
  source: boolean;
  destination?: string;
  unavailableReason?: string | null;
  editing: boolean;
  readOnly?: boolean;
  onEdit?: (item: QueuedFollowUp) => void;
  onRemove?: (id: string) => void;
}
const QueuedFollowUpText = (props: {
  item: QueuedFollowUp;
  destination?: string;
  unavailableReason?: string | null;
}) => {
  const { item, destination, unavailableReason } = props;
  const details = [
    item.sending ? "Sending…" : null,
    item.model,
    ...Object.values(item.params ?? {}).map(String),
    ...(item.attachments?.map((attachment) => attachment.name) ?? []),
  ].filter(Boolean);
  return (
    <>
      <Text lineClamp={2}>{item.prompt}</Text>
      <Text color="fg.muted" textStyle="label/XS" lineClamp={1}>
        {destination === "combine"
          ? (unavailableReason ?? "Release to combine")
          : details.join(" · ") || "Saved request"}
      </Text>
    </>
  );
};
export const QueuedFollowUpRow = (props: QueuedFollowUpRowProps) => {
  const { item, index, editor, source, destination, unavailableReason, editing, readOnly, onEdit, onRemove } = props;
  const disabled = Boolean(readOnly || item.sending || item.steeringDelivery);
  const drag = useDraggable({ id: item.id, data: { item }, disabled });
  const styles = useSlotRecipe({ recipe: queuedFollowUpRecipe })();
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const exit = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const row = useRef<HTMLDivElement | null>(null);
  useEffect(() => () => clearTimeout(exit.current), []);
  useEffect(() => {
    if (editing) row.current?.scrollIntoView({ block: "nearest" });
  }, [editing]);
  const reveal = () => {
    clearTimeout(exit.current);
    setHovered(true);
  };
  const compact = !editor;
  return (
    <Box
      className="group"
      ref={(node: HTMLDivElement | null) => {
        drag.setNodeRef(node);
        row.current = node;
      }}
      css={styles.row}
      data-drag-source={source}
      data-combine-target={destination === "combine" && !unavailableReason}
      data-queued-follow-up-id={item.id}
      data-read-only={readOnly || undefined}
      aria-busy={item.sending || undefined}
      onPointerEnter={reveal}
      onPointerLeave={() => {
        exit.current = setTimeout(() => setHovered(false), 150);
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "touch") reveal();
      }}
      onFocusCapture={() => setFocused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setFocused(false);
      }}
      onClick={(event) => {
        if (!readOnly && !item.sending && compact && !(event.target as Element).closest("button")) onEdit?.(item);
      }}
    >
      {readOnly ? null : (
        <IconButton
          ref={drag.setActivatorNodeRef}
          {...drag.listeners}
          {...drag.attributes}
          aria-label={`Drag queued follow-up ${index + 1}`}
          size="2xs"
          variant="ghost"
          css={styles.handle}
          disabled={disabled}
          onClick={(event) => event.stopPropagation()}
        >
          <GripVertical size={14} />
        </IconButton>
      )}
      <div className="pstdio-stack" style={{ flex: "1", minWidth: 0, gap: "var(--pstdio-space-xs)" }}>
        {editor ??
          (readOnly ? (
            <Box css={styles.content} data-read-only>
              <QueuedFollowUpText item={item} destination={destination} unavailableReason={unavailableReason} />
            </Box>
          ) : (
            <Box asChild css={styles.content}>
              <button
                type="button"
                disabled={item.sending || !onEdit}
                aria-label={`Edit queued message: ${item.prompt}`}
                onClick={() => onEdit?.(item)}
              >
                <QueuedFollowUpText item={item} destination={destination} unavailableReason={unavailableReason} />
              </button>
            </Box>
          ))}
      </div>
      {onRemove && !editor && !disabled ? (
        <HStack css={styles.actions} data-visible={hovered || focused || editing}>
          <IconButton
            aria-label="Remove queued follow-up"
            size="2xs"
            variant="destructive-ghost"
            onClick={(event) => {
              event.stopPropagation();
              onRemove(item.id);
            }}
          >
            <Trash2 size={14} />
          </IconButton>
        </HStack>
      ) : null}
      <QueueDropZone item={item} index={index} kind="before" />
      <QueueDropZone item={item} index={index} kind="combine" />
      <QueueDropZone item={item} index={index} kind="after" />
      {destination === "before" ? <DropIndicator style={{ top: 0 }} /> : null}
      {destination === "after" ? <DropIndicator style={{ bottom: 0 }} /> : null}
    </Box>
  );
};
