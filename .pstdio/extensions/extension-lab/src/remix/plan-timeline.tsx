import { HStack, IconButton, Text } from "@chakra-ui/react";
import { DependencyTimeline, type TimelineDropTarget } from "@pstdio/ui/dependency-timeline";
import { KanbanRendererCard } from "@pstdio/ui/kanban-renderer";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useState } from "react";
import { statusOptions, ziplineTeams } from "../apps/zipline-attributes";
import { isoDay, milestones, type ZiplineIssue } from "../apps/zipline-data";
import { isOpen } from "./release-math";

interface PlanTimelineProps {
  issues: readonly ZiplineIssue[];
  onOpen(id: string): void;
  onMove(id: string, target: { milestone: string; team: string }): void;
}

/** Milestones run down the page, teams run across it, and lines show which work waits for which. */
export const PlanTimeline = ({ issues, onOpen, onMove }: PlanTimelineProps) => {
  const [draggedId, setDraggedId] = useState<string>();
  const [dropTarget, setDropTarget] = useState<TimelineDropTarget>();
  // Teams and milestones fold away. Finished milestones start folded, so the plan opens on what is left.
  const [folded, setFolded] = useState<Readonly<Record<string, boolean>>>({});
  const toggle = (id: string, isFolded: boolean) => setFolded((current) => ({ ...current, [id]: !isFolded }));
  const byId = new Map(issues.map((issue) => [issue.id, issue]));
  const endDrag = () => {
    setDraggedId(undefined);
    setDropTarget(undefined);
  };
  const itemOf = (issue: ZiplineIssue) => ({
    id: issue.id,
    trackId: issue.team,
    dependencies: issue.dependsOn.flatMap((id) => {
      const blocker = byId.get(id);
      // Finished work holds nothing up. Its lines stay only inside one lane, where they keep cards in order.
      const sameLane = blocker?.team === issue.team && blocker.milestone === issue.milestone;
      return blocker && (isOpen(blocker) || sameLane) ? [{ id, done: !isOpen(blocker) }] : [];
    }),
    content: (
      <KanbanRendererCard
        eyebrow={issue.id}
        title={issue.title}
        badges={[
          ...statusOptions
            .filter(({ value }) => value === issue.status)
            .map(({ value, ...badge }) => ({ attributeId: "status", ...badge })),
          { attributeId: "assignee", label: issue.assignee },
        ]}
        onClick={() => onOpen(issue.id)}
        draggable
        onDragStart={(event) => {
          event.dataTransfer.setData("text/plain", issue.id);
          setDraggedId(issue.id);
        }}
        onDragEnd={endDrag}
      />
    ),
  });
  return (
    <DependencyTimeline
      aria-label="Release plan"
      today={isoDay(0)}
      draggedId={draggedId}
      dropTarget={dropTarget}
      tracks={ziplineTeams.map((team) => ({ id: team, label: team, collapsed: folded[team] }))}
      sections={milestones.map(({ id, label, day }) => {
        const work = issues.filter((issue) => issue.milestone === id).sort((a, b) => a.start.localeCompare(b.start));
        const open = work.filter(isOpen).length;
        const collapsed = folded[id] ?? open === 0;
        return {
          id,
          date: isoDay(day),
          complete: open === 0,
          collapsed,
          items: work.map(itemOf),
          header: (
            <HStack h="full" bg="bg" gap="xs">
              <IconButton
                size="2xs"
                variant="ghost"
                aria-label={`${collapsed ? "Show" : "Hide"} ${label}`}
                aria-expanded={!collapsed}
                onClick={() => toggle(id, collapsed)}
              >
                {collapsed ? <ChevronRight /> : <ChevronDown />}
              </IconButton>
              <Text textStyle="label/M/medium">{label}</Text>
              <Text textStyle="label/S/regular" color="fg.muted">
                {open ? `${open} of ${work.length} open` : "Complete"}
              </Text>
            </HStack>
          ),
        };
      })}
      onToggleTrack={(team) => toggle(team, folded[team] ?? false)}
      onDropTarget={setDropTarget}
      onDrop={() => {
        const issue = draggedId ? byId.get(draggedId) : undefined;
        if (issue && dropTarget?.sectionId)
          onMove(issue.id, { milestone: dropTarget.sectionId, team: dropTarget.trackId ?? issue.team });
        endDrag();
      }}
    />
  );
};
