/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { createTreeController, Tree, TreeItem, TreeItemLabel } from "@pstdio/ui-core/components";
import { FileText } from "lucide-react";
import { type DragEvent, useLayoutEffect, useRef, useState } from "react";
import { muted } from "../layout";

const pinned = [
  { value: "overview", label: "Overview" },
  { value: "release", label: "Release notes" },
  { value: "changelog", label: "Changelog" },
];

const reorderable = css({
  position: "relative",
  "&[draggable]": { cursor: "grab" },
  "&[data-dragged]": { cursor: "grabbing", opacity: 0.55 },
  "&[data-drop-edge]::after": {
    content: '""',
    position: "absolute",
    insetInline: "var(--pstdio-space-xs)",
    blockSize: "var(--pstdio-indicator-size)",
    backgroundColor: "var(--ui-ring)",
    pointerEvents: "none",
  },
  '&[data-drop-edge="before"]::after': { insetBlockStart: 0 },
  '&[data-drop-edge="after"]::after': { insetBlockEnd: 0 },
});

const dropEdge = (event: DragEvent) => {
  const rect = event.currentTarget.getBoundingClientRect();
  return event.clientY < rect.top + rect.height / 2 ? "before" : "after";
};

interface DropTarget {
  value: string;
  edge: ReturnType<typeof dropEdge>;
}

export const ReorderableTree = () => {
  const [controller] = useState(createTreeController);
  const [items, setItems] = useState(pinned);
  const [dragged, setDragged] = useState<string>();
  const [target, setTarget] = useState<DropTarget>();
  const [announcement, setAnnouncement] = useState("");
  const focusItem = useRef<string>(null);

  useLayoutEffect(() => {
    if (!focusItem.current || !items.some(({ value }) => value === focusItem.current)) return;
    controller.focus(focusItem.current);
    focusItem.current = null;
  }, [controller, items]);

  const move = (value: string, destination: number) => {
    const source = items.findIndex((item) => item.value === value);
    if (source < 0 || destination < 0 || destination >= items.length || destination === source) return;
    const item = items[source];
    const next = items.filter((entry) => entry.value !== value);
    next.splice(destination, 0, item);
    focusItem.current = value;
    setItems(next);
    setAnnouncement(`${item.label} moved to position ${destination + 1}.`);
  };

  const endDrag = () => {
    setDragged(undefined);
    setTarget(undefined);
  };

  return (
    <>
      <Tree
        aria-label="Pinned pages"
        className="pstdio-tree"
        data-flat
        items={items}
        controller={controller}
        defaultValue="overview"
      >
        {items.map(({ value, label }, index) => (
          <TreeItem
            key={value}
            value={value}
            aria-keyshortcuts="Alt+ArrowUp Alt+ArrowDown"
            onKeyDown={(event) => {
              if (!event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
              event.preventDefault();
              event.stopPropagation();
              move(value, index + (event.key === "ArrowUp" ? -1 : 1));
            }}
          >
            <TreeItemLabel
              draggable
              css={reorderable}
              data-dragged={dragged === value || undefined}
              data-drop-edge={target?.value === value ? target.edge : undefined}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", value);
                setDragged(value);
              }}
              onDragOver={(event) => {
                if (!dragged || dragged === value) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                const edge = dropEdge(event);
                setTarget((active) => (active?.value === value && active.edge === edge ? active : { value, edge }));
              }}
              onDragLeave={(event) => {
                if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
                setTarget((active) => (active?.value === value ? undefined : active));
              }}
              onDrop={(event) => {
                if (!dragged || dragged === value) return;
                event.preventDefault();
                const source = items.findIndex((item) => item.value === dragged);
                const slot = index + Number(dropEdge(event) === "after");
                move(dragged, slot > source ? slot - 1 : slot);
                endDrag();
              }}
              onDragEnd={endDrag}
            >
              <FileText data-pstdio-icon="base" aria-hidden="true" />
              <span>{label}</span>
            </TreeItemLabel>
          </TreeItem>
        ))}
      </Tree>
      <p css={muted}>Drag a page or use Alt+↑ or Alt+↓.</p>
      <p role="status" data-slot="visually-hidden">
        {announcement}
      </p>
    </>
  );
};
