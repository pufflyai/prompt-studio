// Draw one milestone section: a header line that sticks below the track names while the section is in view,
// carrying the milestone's date on the timeline and a drop target for its tickets.
import { Tooltip } from "@pstdio/ui";
import type { DragEvent } from "react";
import type { PlanDeadline } from "../contracts";
import { isComplete } from "../model/filter";
import { type DropTarget, sameTarget } from "./drag";
import { countdown, formatDay } from "./flags";
import { type BandBox, gutterWidth, headerHeight, lineX, padding, trackHeaderHeight } from "./graph-geometry";
import { graphLayers } from "./graph-layers";
import { InlineDate } from "./inline-edit";
import type { PlanViewProps, ViewSection } from "./plan-view";
import { SectionHeader } from "./section-header";
import "./planner-timeline.css";

type BandActions = Pick<
  PlanViewProps,
  "dropTarget" | "onDrop" | "onToggle" | "onDelete" | "onRenameDeadline" | "onRedate" | "onReview"
>;

interface BandProps extends BandActions {
  band: BandBox;
  // Visible graph width: the header line ends at the visible edge, so progress and delete stay on screen.
  viewWidth: number;
  contentLeft: number;
  headerLeft: number;
  zoom: number;
  entry: ViewSection;
  over: (target: DropTarget) => void;
  trackAt: (x: number) => string | null;
}

function dueColor(deadline: PlanDeadline, complete: boolean) {
  if (complete) {
    return "var(--ui-muted-foreground)";
  }

  if (deadline.daysLeft === 0) {
    return "var(--pstdio-fg-warning, var(--ui-destructive))";
  }

  return deadline.daysLeft < 0 ? "var(--ui-destructive)" : "var(--ui-muted-foreground)";
}

// The date and its marker sit on the timeline line and stay at the left edge while the canvas pans sideways.
function DateCell(
  props: {
    deadline: PlanDeadline;
    complete: boolean;
    over: (target: DropTarget) => void;
  } & Pick<BandActions, "onDrop" | "onRedate">,
) {
  const { deadline, complete, over, onDrop, onRedate } = props;
  const color = dueColor(deadline, complete);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: The visible date is a ticket drop target.
    <div
      className="planner-band-date"
      style={{ top: trackHeaderHeight, zIndex: graphLayers.date, width: gutterWidth, height: headerHeight }}
      onDragOver={(event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        over({ deadlineId: deadline.id });
      }}
      onDrop={(event: DragEvent) => {
        event.preventDefault();
        event.stopPropagation();
        onDrop();
      }}
    >
      <Tooltip content={`${deadline.date} · ${countdown(deadline.daysLeft, complete)}`}>
        <span style={{ width: lineX - 10, textAlign: "right", paddingInlineEnd: "var(--pstdio-space-2xs)" }}>
          <InlineDate
            value={deadline.date}
            display={formatDay(deadline.date).split(", ").pop() ?? deadline.date}
            label={`${deadline.name ?? deadline.date} date`}
            color={color}
            onSave={(date) => onRedate(deadline.id, date)}
          />
        </span>
      </Tooltip>
      <span
        aria-hidden="true"
        className="planner-band-marker"
        style={{ left: lineX, background: complete ? "var(--pstdio-fg-success, var(--ui-primary))" : color }}
      />
    </div>
  );
}

export function Band(props: BandProps) {
  const { band, entry, viewWidth, contentLeft, headerLeft, zoom, dropTarget, over, trackAt, ...actions } = props;
  const deadline = entry.section.deadline;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: A ticket can be dropped on any empty part of this milestone.
    <div
      style={{ position: "absolute", left: 0, right: padding / 2, top: band.top, height: band.height }}
      onDragOver={(event: DragEvent) => {
        event.preventDefault();
        const x = (event.clientX - (event.currentTarget.parentElement?.getBoundingClientRect().left ?? 0)) / zoom;
        const target = { deadlineId: band.deadlineId, trackId: trackAt(x) };
        if (!sameTarget(dropTarget, target)) {
          over(target);
        }
      }}
      onDrop={(event: DragEvent) => {
        event.preventDefault();
        actions.onDrop();
      }}
    >
      {deadline ? (
        <DateCell
          deadline={deadline}
          complete={isComplete(entry.section)}
          over={over}
          onDrop={actions.onDrop}
          onRedate={actions.onRedate}
        />
      ) : null}
      <div
        className="planner-band-heading"
        style={{
          top: trackHeaderHeight,
          zIndex: graphLayers.milestone,
          height: headerHeight,
          marginTop: deadline ? -headerHeight : undefined,
        }}
      >
        <div style={{ flexShrink: 0, width: gutterWidth, pointerEvents: "none" }} />
        <div style={{ flexShrink: 0, width: contentLeft - gutterWidth, pointerEvents: "none" }} />
        <div
          style={{
            position: "sticky",
            left: gutterWidth,
            flexShrink: 0,
            width: Math.max(320, viewWidth - headerLeft - padding / 2),
            minWidth: 0,
          }}
        >
          <SectionHeader
            entry={entry}
            onToggle={actions.onToggle}
            onDelete={actions.onDelete}
            onRenameDeadline={actions.onRenameDeadline}
            onReview={actions.onReview}
          />
        </div>
      </div>
      {band.rowCount === 0 && !band.collapsed && !deadline ? (
        <p className="planner-band-empty" style={{ paddingInlineStart: contentLeft }}>
          Every ticket has a deadline
        </p>
      ) : null}
    </div>
  );
}
