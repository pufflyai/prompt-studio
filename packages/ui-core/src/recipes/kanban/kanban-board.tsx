/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { CollectionEnd } from "../../components/collection-end";
import { EmptyState } from "../../components/feedback";
import { muted } from "../../components/layout";
import { WorkbenchScroll } from "../workbench/surfaces";
import { GroupLabel, groupHeader, MoveMenu, PriorityGroups, Properties } from "./kanban-parts";
import type { KanbanItem, KanbanViewProps } from "./kanban-types";

const boardColumns = css({
  display: "grid",
  gridTemplateColumns: "repeat(var(--pstdio-board-columns), minmax(var(--pstdio-board-column-width), 1fr))",
  gap: "var(--pstdio-space-md)",
  minBlockSize: "var(--pstdio-board-min-height)",
  padding: "var(--pstdio-space-md)",
  overflowX: "auto",
});

const lane = css({
  minInlineSize: 0,
  borderRadius: "var(--ui-radius)",
  backgroundColor: "var(--pstdio-surface-subtle)",
  "&[data-drop-target]": { boxShadow: "inset 0 0 0 var(--pstdio-focus-width) var(--ui-ring)" },
});

const boardCard = css({
  position: "relative",
  display: "flex",
  alignItems: "flex-start",
  gap: "var(--pstdio-space-2xs)",
  padding: "var(--pstdio-space-sm)",
  border: "var(--pstdio-border-width) solid var(--pstdio-border-subtle)",
  borderRadius: "calc(var(--ui-radius) * 1.5)",
  backgroundColor: "var(--ui-background)",
  cursor: "pointer",
  "&:hover, &[data-selected]": { borderColor: "var(--ui-ring)" },
  "&[data-dragged]": { opacity: 0.6, cursor: "grabbing" },
});

const cardSelect = css({
  cursor: "inherit",
  display: "grid",
  flex: "1 1 auto",
  justifyContent: "start",
  justifyItems: "start",
  minInlineSize: 0,
  height: "auto",
  minBlockSize: "var(--pstdio-row-height)",
  padding: "var(--pstdio-space-xs)",
  border: 0,
  backgroundColor: "transparent",
  whiteSpace: "normal",
  overflowWrap: "anywhere",
  textAlign: "start",
  fontSize: "var(--pstdio-font-small)",
  "&:hover:not([data-disabled])": { backgroundColor: "transparent" },
  "&:focus-visible": { outlineOffset: "var(--pstdio-focus-inset)" },
});

export const KanbanBoard = <S extends string>({
  stages,
  items,
  selected,
  showPriority,
  showOwner,
  groupByPriority,
  stagePages,
  ItemDetails,
  onSelect,
  onMove,
}: KanbanViewProps<S>) => {
  const [dragged, setDragged] = useState<KanbanItem<S>>();
  const [target, setTarget] = useState<S>();
  const clearDrag = () => {
    setDragged(undefined);
    setTarget(undefined);
  };
  return (
    <section aria-label="Kanban board" css={[boardColumns, { "--pstdio-board-columns": stages.length }]}>
      {stages.map((stage) => {
        const page = stagePages?.[stage.id];
        const tasks = items.filter((item) => item.stage === stage.id);
        return (
          <section
            key={stage.id}
            aria-label={stage.label}
            css={lane}
            data-drop-target={target === stage.id || undefined}
            onDragOver={(event) => {
              if (!dragged) return;
              setTarget(dragged.stage === stage.id ? undefined : stage.id);
              if (dragged.stage === stage.id) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = "move";
            }}
            onDrop={(event) => {
              if (!dragged) return;
              event.preventDefault();
              onMove(dragged.id, stage.id);
              clearDrag();
            }}
          >
            <header css={groupHeader}>
              <GroupLabel stage={stage} count={page?.count ?? tasks.length} />
            </header>
            <WorkbenchScroll
              label={`${stage.label} cards`}
              css={{ blockSize: "auto", maxBlockSize: "var(--pstdio-list-max-height)" }}
            >
              <div
                css={{
                  display: "grid",
                  gap: "var(--pstdio-space-sm)",
                  padding: "0 var(--pstdio-space-md) var(--pstdio-space-md)",
                }}
              >
                <PriorityGroups
                  items={tasks}
                  enabled={groupByPriority}
                  renderRows={(group) =>
                    group.map((item) => (
                      <article
                        key={item.id}
                        css={boardCard}
                        data-selected={selected === item.id || undefined}
                        data-dragged={dragged?.id === item.id || undefined}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.effectAllowed = "move";
                          event.dataTransfer.setData("text/plain", item.id);
                          setDragged(item);
                        }}
                        onDragEnd={clearDrag}
                      >
                        <Button
                          css={cardSelect}
                          aria-current={selected === item.id || undefined}
                          aria-label={item.title}
                          onClick={() => onSelect(item.id)}
                        >
                          {item.title}
                          {ItemDetails && <ItemDetails item={item} />}
                          <Properties item={item} showPriority={showPriority} showOwner={showOwner} />
                        </Button>
                        <MoveMenu item={item} stages={stages} onMove={onMove} />
                      </article>
                    ))
                  }
                />
                {!tasks.length && !page?.loading && !page?.onLoadMore && (
                  <EmptyState css={muted}>No matching cards</EmptyState>
                )}
                {page && (
                  <CollectionEnd
                    key={page.cursor}
                    count={tasks.length}
                    loading={Boolean(page.loading)}
                    onLoadMore={page.onLoadMore}
                    loadingLabel="Loading more cards…"
                  />
                )}
              </div>
            </WorkbenchScroll>
          </section>
        );
      })}
    </section>
  );
};
