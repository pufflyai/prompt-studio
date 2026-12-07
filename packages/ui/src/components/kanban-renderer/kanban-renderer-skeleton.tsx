import { Skeleton } from "@pstdio/ui-core/components";
import { computePaddingLeft } from "../list-row/list-row-root-props";
import type { KanbanRendererSettings } from "./types";
import "./kanban-board.css";

interface KanbanRendererSkeletonProps {
  viewMode: KanbanRendererSettings["viewMode"];
}

// Fixed widths keep the placeholder layout identical on every mount.
const columnLabelWidths = ["4rem", "3rem", "5rem", "3.5rem"];
const cardTitleWidths = [["100%", "7.5rem"], ["100%"], ["100%", "6rem"], ["100%", "8.75rem"]];
const rowTitleWidths = ["20rem", "15rem", "17.5rem", "12.5rem", "22.5rem", "16.25rem"];

const Bar = ({ width, height = "0.75rem" }: { width: string; height?: string }) => (
  <Skeleton style={{ inlineSize: width, blockSize: height, maxInlineSize: "100%", flexShrink: 0 }} />
);

const ViewBarSkeleton = () => (
  <div className="pstdio-kanban-view-bar-skeleton">
    <Bar width="4.5rem" />
    <Bar width="3.5rem" />
    <Bar width="4rem" />
  </div>
);

export const KanbanCardSkeleton = ({ titleWidths = cardTitleWidths[0] }: { titleWidths?: string[] }) => (
  <div className="pstdio-kanban-card">
    <Bar width="2rem" height="0.625rem" />
    {titleWidths.map((width) => (
      <Bar key={width} width={width} />
    ))}
    <div className="pstdio-kanban-card-meta">
      <Bar width="2.75rem" height="1rem" />
      <Bar width="1.75rem" height="1rem" />
    </div>
  </div>
);

const BoardSkeleton = () => (
  <div className="pstdio-kanban-board-columns pstdio-kanban-board-skeleton">
    {columnLabelWidths.map((labelWidth, column) => (
      <div key={column} className="pstdio-kanban-column">
        <div className="pstdio-kanban-column-header">
          <Skeleton className="pstdio-kanban-skeleton-dot" />
          <Bar width={labelWidth} />
        </div>
        {Array.from({ length: 3 - (column % 2) }, (_, card) => (
          <div key={card} className="pstdio-kanban-entry">
            <KanbanCardSkeleton titleWidths={cardTitleWidths[(column + card) % cardTitleWidths.length]} />
          </div>
        ))}
      </div>
    ))}
  </div>
);

const KanbanListRowSkeleton = ({ titleWidth }: { titleWidth: string }) => (
  <div className="pstdio-kanban-list-skeleton-row">
    <Skeleton className="pstdio-kanban-skeleton-dot" />
    <Bar width="2rem" height="0.625rem" />
    <Bar width={`min(${titleWidth}, 50%)`} />
    <div className="pstdio-kanban-skeleton-actions">
      <Bar width="2.75rem" height="1rem" />
      <Bar width="2.25rem" height="0.625rem" />
    </div>
  </div>
);

export const KanbanListSkeletonRows = ({ count, depth = 0 }: { count: number; depth?: number }) => (
  <div style={{ paddingInlineStart: computePaddingLeft(depth) }}>
    {Array.from({ length: count }, (_, row) => (
      <KanbanListRowSkeleton key={row} titleWidth={rowTitleWidths[row % rowTitleWidths.length]} />
    ))}
  </div>
);

/** Stands in for the whole renderer until it knows its views and fields, so no label shows a raw id. */
export const KanbanRendererSkeleton = ({ viewMode }: KanbanRendererSkeletonProps) => (
  <section className="pstdio-kanban-skeleton" aria-busy="true" aria-label="Loading">
    <ViewBarSkeleton />
    {viewMode === "board" ? <BoardSkeleton /> : <KanbanListSkeletonRows count={12} />}
  </section>
);
