/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import {
  ScrollArea,
  ScrollAreaContent,
  ScrollAreaScrollbar,
  ScrollAreaThumb,
  ScrollAreaViewport,
} from "@ui-sdk/react/scroll-area";
import { ChevronRight } from "lucide-react";
import { type DragEvent, useState } from "react";
import { CollectionEnd } from "../../components/collection-end";
import { EmptyState } from "../../components/feedback";
import { muted, row } from "../../components/layout";
import { signalColor } from "../../components/status-label";
import { GroupLabel, groupHeader, itemTitle, MoveMenu, PriorityGroups, Properties } from "./kanban-parts";
import type { KanbanItem, KanbanPlacement, KanbanViewProps } from "./kanban-types";

const listRow = css({
  display: "flex",
  alignItems: "center",
  minInlineSize: 0,
  borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  "&:hover": { backgroundColor: "var(--pstdio-surface-hover)" },
  "&[data-selected]": { backgroundColor: "var(--ui-muted)" },
});

const selectRow = css({
  flex: "1 1 auto",
  minInlineSize: 0,
  blockSize: "var(--pstdio-row-height)",
  border: 0,
  borderRadius: 0,
  justifyContent: "space-between",
  gap: "var(--pstdio-space-sm)",
  backgroundColor: "transparent",
  fontSize: "var(--pstdio-font-small)",
  "&:hover:not([data-disabled])": { backgroundColor: "transparent" },
  "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
});

const draggableRow = css({
  position: "relative",
  '&[draggable="true"] > button:first-of-type': { cursor: "pointer" },
  "&[data-dragged]": { opacity: 0.6 },
  "&[data-dragged] > button:first-of-type": { cursor: "grabbing" },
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

const groupDrop = css({
  "&[data-drop-group]": { boxShadow: "inset 0 0 0 var(--pstdio-focus-width) var(--ui-ring)" },
});

const placementAt = (event: DragEvent, targetId: string): KanbanPlacement => {
  const rect = event.currentTarget.getBoundingClientRect();
  return { targetId, edge: event.clientY < rect.top + rect.height / 2 ? "before" : "after" };
};

export const KanbanList = <S extends string>({
  grouped,
  manualOrder = true,
  ...view
}: KanbanViewProps<S> & { grouped: boolean; manualOrder?: boolean }) => {
  const { ItemDetails, page, stagePages } = view;
  const hasPendingStage =
    grouped &&
    view.stages.some(({ id }) => {
      const stage = stagePages?.[id];
      return stage?.loading || stage?.onLoadMore;
    });
  const [dragged, setDragged] = useState<KanbanItem<S>>();
  const [placement, setPlacement] = useState<KanbanPlacement>();
  const [dropGroup, setDropGroup] = useState<S>();

  const finishDrag = () => {
    setDragged(undefined);
    setPlacement(undefined);
    setDropGroup(undefined);
  };

  const placeItem = (source: KanbanItem<S>, target: KanbanItem<S>, position: KanbanPlacement) => {
    const stage = grouped ? target.stage : source.stage;
    const canPosition = manualOrder && (!grouped || !view.groupByPriority || source.priority === target.priority);
    view.onMove(source.id, stage, canPosition ? position : undefined);
  };

  const renderRows = (items: KanbanItem<S>[]) => (
    <ul css={{ listStyle: "none", padding: 0, margin: 0 }}>
      {items.map((item, index) => {
        const stage = view.stages.find(({ id }) => id === item.stage);
        return (
          <li
            key={item.id}
            css={[listRow, draggableRow]}
            draggable={grouped || manualOrder}
            data-selected={view.selected === item.id || undefined}
            data-dragged={dragged?.id === item.id || undefined}
            data-drop-edge={placement?.targetId === item.id ? placement.edge : undefined}
            onDragStart={(event) => {
              event.dataTransfer.effectAllowed = "move";
              event.dataTransfer.setData("text/plain", item.id);
              setDragged(item);
            }}
            onDragOver={(event) => {
              if (!dragged || dragged.id === item.id) return;
              if (!manualOrder && dragged.stage === item.stage) return;
              event.preventDefault();
              event.stopPropagation();
              event.dataTransfer.dropEffect = "move";
              const target = placementAt(event, item.id);
              setDropGroup(undefined);
              setPlacement((current) =>
                current?.targetId === target.targetId && current.edge === target.edge ? current : target,
              );
            }}
            onDragLeave={(event) => {
              if (event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
              setPlacement((current) => (current?.targetId === item.id ? undefined : current));
            }}
            onDrop={(event) => {
              if (!dragged || dragged.id === item.id) return;
              event.preventDefault();
              event.stopPropagation();
              placeItem(dragged, item, placementAt(event, item.id));
              finishDrag();
            }}
            onDragEnd={finishDrag}
          >
            <Button
              aria-current={view.selected === item.id || undefined}
              aria-label={item.title}
              aria-keyshortcuts={manualOrder ? "Alt+ArrowUp Alt+ArrowDown" : undefined}
              css={selectRow}
              onClick={() => view.onSelect(item.id)}
              onKeyDown={(event) => {
                if (!manualOrder || !event.altKey || !["ArrowUp", "ArrowDown"].includes(event.key)) return;
                event.preventDefault();
                const direction = event.key === "ArrowUp" ? -1 : 1;
                const target = items[index + direction];
                if (!target) return;
                const button = event.currentTarget;
                placeItem(item, target, { targetId: target.id, edge: direction === -1 ? "before" : "after" });
                requestAnimationFrame(() => button.focus({ preventScroll: true }));
              }}
            >
              <span css={[row, { flexWrap: "nowrap", minInlineSize: 0 }]}>
                {stage?.Icon && (
                  <stage.Icon
                    aria-hidden="true"
                    data-pstdio-icon="base"
                    css={{ color: signalColor(stage.tone ?? "neutral") }}
                  />
                )}
                <span css={itemTitle}>{item.title}</span>
              </span>
              {ItemDetails && <ItemDetails item={item} />}
              <Properties item={item} showPriority={view.showPriority} showOwner={view.showOwner} />
            </Button>
            <MoveMenu item={item} stages={view.stages} onMove={view.onMove} />
          </li>
        );
      })}
    </ul>
  );

  return (
    <ScrollArea css={{ border: 0, borderRadius: 0 }}>
      <ScrollAreaViewport
        render={<section aria-label={grouped ? "Grouped task list" : "Task list"} />}
        css={{ minBlockSize: "var(--pstdio-picker-height)", maxBlockSize: "var(--pstdio-list-max-height)" }}
      >
        <ScrollAreaContent css={{ padding: 0 }}>
          {!grouped && renderRows(view.items)}
          {grouped &&
            view.stages.map((stage) => {
              const tasks = view.items.filter((item) => item.stage === stage.id);
              const stagePage = stagePages?.[stage.id];
              if (!tasks.length && !dragged && !stagePage?.loading && !stagePage?.onLoadMore) return null;
              return (
                <Collapsible key={stage.id} defaultOpen>
                  <CollapsibleTrigger
                    css={[
                      groupHeader,
                      groupDrop,
                      {
                        inlineSize: "100%",
                        border: 0,
                        borderRadius: 0,
                        borderBlockEnd: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
                        backgroundColor: "var(--pstdio-surface-subtle)",
                        "&:hover": { backgroundColor: "var(--pstdio-surface-hover)" },
                        "&[data-open] > svg:first-of-type": { rotate: "90deg" },
                      },
                    ]}
                    data-drop-group={dropGroup === stage.id || undefined}
                    onDragOver={(event) => {
                      if (!dragged || dragged.stage === stage.id) return;
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setPlacement(undefined);
                      setDropGroup(stage.id);
                    }}
                    onDragLeave={() => setDropGroup((current) => (current === stage.id ? undefined : current))}
                    onDrop={(event) => {
                      if (!dragged || dragged.stage === stage.id) return;
                      event.preventDefault();
                      view.onMove(dragged.id, stage.id);
                      finishDrag();
                    }}
                  >
                    <ChevronRight aria-hidden="true" data-pstdio-icon="base" css={muted} />
                    <GroupLabel stage={stage} count={stagePage?.count ?? tasks.length} />
                  </CollapsibleTrigger>
                  <CollapsiblePanel>
                    <PriorityGroups items={tasks} enabled={view.groupByPriority} renderRows={renderRows} />
                    {!page && stagePage && (
                      <CollectionEnd
                        key={stagePage.cursor}
                        count={tasks.length}
                        loading={Boolean(stagePage.loading)}
                        onLoadMore={stagePage.onLoadMore}
                        loadingLabel="Loading more tasks…"
                      />
                    )}
                  </CollapsiblePanel>
                </Collapsible>
              );
            })}
          {!view.items.length && !page?.loading && !page?.onLoadMore && !hasPendingStage && (
            <EmptyState css={muted}>No tasks match.</EmptyState>
          )}
          {page && (
            <CollectionEnd
              key={page.cursor}
              count={view.items.length}
              loading={Boolean(page.loading)}
              onLoadMore={page.onLoadMore}
              loadingLabel="Loading more tasks…"
            />
          )}
        </ScrollAreaContent>
      </ScrollAreaViewport>
      <ScrollAreaScrollbar>
        <ScrollAreaThumb />
      </ScrollAreaScrollbar>
    </ScrollArea>
  );
};
