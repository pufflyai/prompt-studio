import { useDraggable } from "@dnd-kit/core";
import { Button } from "@ui-sdk/react/button";
import { GripVertical, Trash2 } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { DropIndicator } from "@/components/primitives/drop-indicator";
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
      <span className="pstdio-queued-prompt">{item.prompt}</span>
      <span className="pstdio-queued-details">
        {destination === "combine"
          ? (unavailableReason ?? "Release to combine")
          : details.join(" · ") || "Saved request"}
      </span>
    </>
  );
};
export const QueuedFollowUpRow = (props: QueuedFollowUpRowProps) => {
  const { item, index, editor, source, destination, unavailableReason, editing, readOnly, onEdit, onRemove } = props;
  const disabled = Boolean(readOnly || item.sending || item.steeringDelivery);
  const drag = useDraggable({ id: item.id, data: { item }, disabled });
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
    // biome-ignore lint/a11y/noStaticElementInteractions: The row extends pointer access to its Edit button.
    // biome-ignore lint/a11y/useKeyWithClickEvents: The Edit button is reachable by keyboard.
    <div
      className="group pstdio-queued-row"
      ref={(node: HTMLDivElement | null) => {
        drag.setNodeRef(node);
        row.current = node;
      }}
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
        <Button
          ref={drag.setActivatorNodeRef}
          {...drag.listeners}
          {...drag.attributes}
          aria-label={`Drag queued follow-up ${index + 1}`}
          data-size="2xs"
          data-variant="ghost"
          className="pstdio-queued-handle"
          disabled={disabled}
          onClick={(event) => event.stopPropagation()}
        >
          <GripVertical size={14} />
        </Button>
      )}
      <div className="pstdio-stack" style={{ flex: "1", minWidth: 0, gap: "var(--pstdio-space-xs)" }}>
        {editor ??
          (readOnly ? (
            <div className="pstdio-queued-content" data-read-only>
              <QueuedFollowUpText item={item} destination={destination} unavailableReason={unavailableReason} />
            </div>
          ) : (
            <button
              className="pstdio-queued-content"
              type="button"
              disabled={item.sending || !onEdit}
              aria-label={`Edit queued message: ${item.prompt}`}
              onClick={() => onEdit?.(item)}
            >
              <QueuedFollowUpText item={item} destination={destination} unavailableReason={unavailableReason} />
            </button>
          ))}
      </div>
      {onRemove && !editor && !disabled ? (
        <div className="pstdio-queued-actions" data-visible={hovered || focused || editing}>
          <Button
            aria-label="Remove queued follow-up"
            data-size="2xs"
            data-variant="destructive-ghost"
            onClick={(event) => {
              event.stopPropagation();
              onRemove(item.id);
            }}
          >
            <Trash2 size={14} />
          </Button>
        </div>
      ) : null}
      <QueueDropZone item={item} index={index} kind="before" />
      <QueueDropZone item={item} index={index} kind="combine" />
      <QueueDropZone item={item} index={index} kind="after" />
      {destination === "before" ? <DropIndicator style={{ top: 0 }} /> : null}
      {destination === "after" ? <DropIndicator style={{ bottom: 0 }} /> : null}
    </div>
  );
};
