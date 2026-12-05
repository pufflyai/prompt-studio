/** @jsxImportSource @emotion/react */

import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { GripVertical, type LucideIcon } from "lucide-react";
import { type DragEvent, useRef, useState } from "react";
import { type ColumnEdge, moveColumn } from "./column-order";
import { IconButton } from "./icon-button";
import { muted } from "./layout";
import { PickerSearch } from "./picker-search";

export interface DisplayColumn {
  id: string;
  label: string;
  visible: boolean;
  icon?: LucideIcon;
  fixed?: boolean;
  onChange: (visible: boolean) => void;
}

type Drop = { id: string; edge: ColumnEdge };

export { moveColumn } from "./column-order";

const option = css({
  position: "relative",
  display: "flex",
  alignItems: "center",
  minInlineSize: 0,
  gap: "var(--ui-spacing)",
  paddingInline: "var(--ui-spacing)",
  "&:hover, &:focus-within": { backgroundColor: "var(--pstdio-surface-hover)" },
  "&[data-dragged]": { opacity: 0.55 },
  "&[data-drop-edge]::after": {
    content: '""',
    position: "absolute",
    insetInline: "var(--ui-spacing)",
    blockSize: "var(--pstdio-indicator-size)",
    backgroundColor: "var(--ui-ring)",
    pointerEvents: "none",
  },
  '&[data-drop-edge="before"]::after': { insetBlockStart: 0 },
  '&[data-drop-edge="after"]::after': { insetBlockEnd: 0 },
});

const edgeAt = (event: DragEvent) => {
  const bounds = event.currentTarget.getBoundingClientRect();
  return event.clientY < bounds.top + bounds.height / 2 ? "before" : "after";
};

export const DisplayColumns = ({
  columns,
  onMove,
}: {
  columns: DisplayColumn[];
  onMove: (id: string, target: string, edge: ColumnEdge) => void;
}) => {
  const [query, setQuery] = useState("");
  const [source, setSource] = useState<string>();
  const [drop, setDrop] = useState<Drop>();
  const [announcement, setAnnouncement] = useState("");
  const dragged = useRef<string>(null);
  const needle = query.trim().toLowerCase();
  const shown = columns.filter(({ label }) => label.toLowerCase().includes(needle));

  const endDrag = () => {
    dragged.current = null;
    setSource(undefined);
    setDrop(undefined);
  };

  const announceMove = (from: string, target: string, edge: ColumnEdge) => {
    const order = columns.map(({ id }) => id);
    if (moveColumn(order, from, target, edge) === order) return;
    onMove(from, target, edge);
    setAnnouncement(
      `${columns.find(({ id }) => id === from)?.label} moved ${edge} ${columns.find(({ id }) => id === target)?.label}.`,
    );
  };

  return (
    <>
      <PickerSearch label="Search columns" value={query} onChange={setQuery} />
      <ScrollArea css={{ border: 0, borderRadius: 0 }}>
        <ScrollAreaViewport css={{ maxBlockSize: "var(--pstdio-picker-height)", overscrollBehavior: "contain" }}>
          <ScrollAreaContent css={{ padding: "var(--ui-spacing)" }}>
            <ul
              aria-label="Columns"
              css={{ display: "grid", gap: "var(--pstdio-border-width)", listStyle: "none", padding: 0, margin: 0 }}
            >
              {shown.map(({ id, label, icon: Icon, visible, fixed, onChange }, index) => (
                <li
                  key={id}
                  css={option}
                  data-menu-row=""
                  data-dragged={source === id || undefined}
                  data-drop-edge={drop?.id === id ? drop.edge : undefined}
                  onDragOver={(event) => {
                    if (!dragged.current || dragged.current === id) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    const edge = edgeAt(event);
                    setDrop((current) => (current?.id === id && current.edge === edge ? current : { id, edge }));
                  }}
                  onDragLeave={(event) => {
                    if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))
                      return;
                    setDrop((current) => (current?.id === id ? undefined : current));
                  }}
                  onDrop={(event) => {
                    if (!dragged.current || dragged.current === id) return;
                    event.preventDefault();
                    announceMove(dragged.current, id, edgeAt(event));
                    endDrag();
                  }}
                >
                  <IconButton
                    aria-label={`Reorder ${label} column`}
                    aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
                    className="pstdio-action-quiet"
                    css={[
                      {
                        paddingInline: 0,
                        color: "var(--ui-muted-foreground)",
                        cursor: source === id ? "grabbing" : "grab",
                      },
                    ]}
                    draggable
                    onDragStart={(event) => {
                      dragged.current = id;
                      setSource(id);
                      event.dataTransfer.setData("text/plain", id);
                      event.dataTransfer.effectAllowed = "move";
                    }}
                    onDragEnd={endDrag}
                    onKeyDown={(event) => {
                      if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                      event.preventDefault();
                      event.stopPropagation();
                      const direction = event.key === "ArrowUp" ? -1 : 1;
                      const target = shown[index + direction];
                      if (!target) return;
                      const handle = event.currentTarget;
                      announceMove(id, target.id, direction === -1 ? "before" : "after");
                      requestAnimationFrame(() => handle.focus({ preventScroll: true }));
                    }}
                  >
                    <GripVertical data-pstdio-icon="small" aria-hidden="true" />
                  </IconButton>
                  <Button
                    className="pstdio-menu-option"
                    data-variant="ghost"
                    aria-pressed={visible}
                    disabled={fixed}
                    onClick={() => onChange(!visible)}
                  >
                    {Icon && <Icon aria-hidden="true" data-pstdio-icon="small" css={[muted, { flexShrink: 0 }]} />}
                    <span>{label}</span>
                  </Button>
                </li>
              ))}
            </ul>
            {!shown.length && <span css={[muted, { paddingInline: "var(--ui-spacing)" }]}>No matching columns</span>}
          </ScrollAreaContent>
        </ScrollAreaViewport>
        <ScrollAreaScrollbar>
          <ScrollAreaThumb />
        </ScrollAreaScrollbar>
      </ScrollArea>
      <p role="status" data-slot="visually-hidden">
        {announcement}
      </p>
    </>
  );
};
