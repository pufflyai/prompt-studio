// biome-ignore-all lint/a11y/noNoninteractiveTabindex: Keyboard focus reveals status and prerequisite details.
import { getIconComponent, Tooltip } from "@pstdio/ui";
import { CollectionBadge } from "@pstdio/ui/kanban-renderer";
import {
  REVIEW_REQUEST_ICON,
  reviewRequestCountSummary,
  reviewRequestSummary,
} from "../../data/review-request-summary";
import type { PlanRow } from "../contracts";
import "./planner-timeline.css";

export function StatusIcon(props: { row: PlanRow }) {
  const { row } = props;
  const label = row.status?.name ?? "No status";
  const prerequisites = row.dependsOn.filter(({ done }) => !done).map(({ shorthand }) => shorthand);
  const tooltip = [label, prerequisites.length ? `Needs ${prerequisites.join(", ")}` : "", row.blockedReason ?? ""]
    .filter(Boolean)
    .join(" · ");
  const Icon = getIconComponent(row.status?.icon ?? "circle");
  const color = row.status?.color
    ? `var(--pstdio-${row.status.color}-fg, var(--chakra-colors-${row.status.color}-fg, var(--ui-muted-foreground)))`
    : "var(--ui-muted-foreground)";
  return (
    <Tooltip content={tooltip}>
      <span role="img" aria-label={label} tabIndex={0} className="planner-ticket-status" style={{ color }}>
        <Icon />
      </span>
    </Tooltip>
  );
}

export function ReviewStatusIcon(props: { row: PlanRow; onOpen?: () => void }) {
  const { row, onOpen } = props;
  const summary = row.reviewCounts
    ? reviewRequestCountSummary(row.reviewCounts.total, row.reviewCounts.pending)
    : reviewRequestSummary({ requests: row.requests, errors: row.requestErrors });
  if (!summary) return null;
  return (
    <span
      onClickCapture={(event) => {
        // Mouse activation does not focus buttons in every browser; restore this trigger on dismissal.
        if (onOpen) event.currentTarget.querySelector("button")?.focus({ preventScroll: true });
      }}
    >
      <CollectionBadge
        label={String(summary.count)}
        icon={REVIEW_REQUEST_ICON}
        color={summary.color}
        tooltip={summary.tooltip}
        onClick={onOpen}
      />
    </span>
  );
}
