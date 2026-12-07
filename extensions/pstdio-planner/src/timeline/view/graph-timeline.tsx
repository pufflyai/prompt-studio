// Draw the milestone timeline line in the graph's left gutter and preview a new milestone where it is hovered.
// Each milestone's date and marker belong to its sticky header row, which sits on this line.
import { Button } from "@ui-sdk/react/button";
import { ChevronRight, Plus } from "lucide-react";
import { type MouseEvent, useRef, useState } from "react";
import type { PlanSection } from "../contracts";
import { ghostDate, type TimelineAnchor } from "../model/calendar";
import type { DropTarget } from "./drag";
import { formatDay } from "./flags";
import { type BandBox, gutterWidth, headerHeight, lineX, padding } from "./graph-geometry";
import { graphLayers } from "./graph-layers";
import "./planner-timeline.css";

interface Props {
  bands: BandBox[];
  sections: PlanSection[];
  today: string;
  height: number;
  contentLeft: number;
  zoom: number;
  dropTarget?: DropTarget;
  onCreate: (date: string) => void;
}

interface Dated {
  band: BandBox;
  section: PlanSection & { deadline: NonNullable<PlanSection["deadline"]> };
  y: number;
}

const Line = ({ top, height, dotted }: { top: number; height: number; dotted?: boolean }) => (
  <span
    className="planner-milestone-line"
    style={{ left: lineX - 1, top, height: Math.max(0, height), borderInlineStartStyle: dotted ? "dotted" : "solid" }}
  />
);

const Bubble = ({ y }: { y: number }) => <span className="planner-milestone-ghost" style={{ left: lineX, top: y }} />;

function useGhost(anchors: TimelineAnchor[], today: string, dragging: boolean, zoom: number) {
  const [ghost, setGhost] = useState<{ y: number; date: string }>();
  const ghostRef = useRef<HTMLButtonElement>(null);
  const gutterRef = useRef<HTMLButtonElement>(null);
  const move = (event: MouseEvent<HTMLElement>) => {
    const y = (event.clientY - (gutterRef.current?.getBoundingClientRect().top ?? 0)) / zoom;
    // Hovering an existing milestone shows that milestone rather than a new one.
    const onMilestone = anchors.some((anchor) => Math.abs(anchor.y - y) < headerHeight / 2 + 4);
    setGhost(dragging || onMilestone ? undefined : { y, date: ghostDate(anchors, y, today) });
  };
  // Moving between the line and the preview keeps the preview, so it can be clicked.
  const leave = (event: MouseEvent<HTMLElement>) => {
    const next = event.relatedTarget;
    const inside = (element: HTMLElement | null) => next instanceof Node && element?.contains(next);
    if (!inside(ghostRef.current) && !inside(gutterRef.current)) {
      setGhost(undefined);
    }
  };
  return { ghost, ghostRef, gutterRef, move, leave };
}

export function GraphTimeline(props: Props) {
  const { bands, sections, today, height, contentLeft, zoom, dropTarget, onCreate } = props;
  const dated = bands.flatMap((band) => {
    const section = sections.find(({ deadline }) => deadline?.id === band.deadlineId);
    return section?.deadline ? [{ band, section, y: band.top + headerHeight / 2 } as Dated] : [];
  });
  const anchors = dated.map(({ y, section }) => ({ y, date: section.deadline.date }));
  const { ghost, ghostRef, gutterRef, move, leave } = useGhost(anchors, today, dropTarget !== undefined, zoom);
  const first = dated[0]?.y ?? padding;
  const last = dated[dated.length - 1]?.y ?? padding;

  return (
    <>
      <button
        type="button"
        ref={gutterRef}
        aria-label="Milestone timeline"
        className="planner-milestone-gutter"
        data-preview={Boolean(ghost) || undefined}
        style={{ zIndex: graphLayers.gutter, width: gutterWidth, height }}
        data-canvas-control
        onMouseMove={move}
        onMouseLeave={leave}
        onClick={(event) => {
          if (ghost) onCreate(ghost.date);
          else if (event.detail === 0) onCreate(today);
        }}
      >
        <Line top={first} height={last - first} />
        <Line top={last} height={height - last} dotted />
        {ghost ? <Bubble y={ghost.y} /> : null}
      </button>
      {ghost ? (
        <Button
          ref={ghostRef}
          className="planner-milestone-preview"
          data-canvas-control
          data-variant="outline"
          aria-label={`Create milestone on ${ghost.date}`}
          style={{
            zIndex: graphLayers.milestonePreview,
            left: contentLeft,
            right: padding / 2,
            top: ghost.y - headerHeight / 2,
            height: headerHeight,
          }}
          onMouseLeave={leave}
          onClick={() => onCreate(ghost.date)}
        >
          <ChevronRight size={14} aria-hidden="true" />
          <Plus size={14} aria-hidden="true" />
          <span className="planner-timeline-label">New milestone · {formatDay(ghost.date)}</span>
        </Button>
      ) : null}
    </>
  );
}
