// biome-ignore-all lint/a11y/noNoninteractiveTabindex: Keyboard focus reveals the detailed milestone progress tooltip.
// Draw a milestone header as one line: toggle, editable name, status icons, a rule to the progress bar, and delete.
import { Tooltip } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { CheckCircle2, ChevronsDownUp, ChevronsUpDown, MessageCircleWarning, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { isComplete } from "../model/filter";
import { statusProgress } from "../model/status-progress";
import { formatDay } from "./flags";
import { InlineText } from "./inline-edit";
import { MilestoneEta } from "./milestone-eta";
import type { PlanViewProps, ViewSection } from "./plan-view";
import "./planner-timeline.css";

type Props = Pick<PlanViewProps, "onToggle" | "onDelete" | "onRenameDeadline" | "onReview"> & {
  entry: ViewSection;
};

function Progress(props: { entry: ViewSection }) {
  const { entry } = props;
  const { done, total } = entry.section.counts;
  const groups = statusProgress(entry.section.rows);
  const summary = [`${done} of ${total} tickets done`, ...groups.map(({ name, count }) => `${name}: ${count}`)].join(
    " · ",
  );
  return (
    <Tooltip content={summary}>
      <div
        role="progressbar"
        aria-label="Milestone progress"
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={done}
        aria-valuetext={summary}
        className="planner-milestone-progress"
        tabIndex={0}
      >
        {groups.map(({ id, name, color, count }) => (
          <span
            key={id ?? "no-status"}
            aria-hidden="true"
            title={`${name}: ${count}`}
            style={{
              width: `${(count / total) * 100}%`,
              background: `var(--pstdio-${color.replaceAll(".", "-")}, var(--chakra-colors-${color.replaceAll(".", "-")}, var(--ui-muted-foreground)))`,
            }}
          />
        ))}
      </div>
    </Tooltip>
  );
}

// Deleting asks for a second click, so a stray click cannot remove a milestone.
function DeleteButton(props: { deadlineId: string; label: string } & Pick<Props, "onDelete">) {
  const { deadlineId, label, onDelete } = props;
  const [confirming, setConfirming] = useState(false);
  return (
    <Tooltip content={confirming ? "Click again to delete; its tickets become unscheduled" : "Delete milestone"}>
      <Button
        data-size="2xs"
        data-variant="destructive-ghost"
        aria-label={confirming ? `Confirm deleting ${label}` : `Delete ${label}`}
        onBlur={() => setConfirming(false)}
        onMouseLeave={() => setConfirming(false)}
        onClick={() => (confirming ? onDelete(deadlineId) : setConfirming(true))}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </Tooltip>
  );
}

export function SectionHeader(props: Props) {
  const { entry, onToggle, onDelete, onRenameDeadline, onReview } = props;
  const toggle = useRef<HTMLButtonElement>(null);
  const review = useRef<HTMLButtonElement>(null);
  const { deadline, counts } = entry.section;
  const complete = isComplete(entry.section);
  const label = deadline ? (deadline.name ?? formatDay(deadline.date)) : "Unscheduled";
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: "var(--pstdio-space-md)",
        height: "100%",
        minWidth: 0,
        paddingRight: "var(--pstdio-space-lg)",
        backgroundColor: "var(--ui-background)",
      }}
    >
      <Tooltip content={`${entry.collapsed ? "Expand" : "Collapse"} ${label}`}>
        <Button
          data-size="2xs"
          data-variant="ghost"
          style={{ color: "var(--pstdio-fg-disabled, var(--ui-muted-foreground))" }}
          ref={toggle}
          aria-label={`${entry.collapsed ? "Expand" : "Collapse"} ${label}`}
          onClick={() => onToggle(deadline?.id ?? null)}
        >
          {entry.collapsed ? <ChevronsUpDown aria-hidden="true" /> : <ChevronsDownUp aria-hidden="true" />}
        </Button>
      </Tooltip>
      {deadline ? (
        <InlineText
          value={deadline.name ?? ""}
          placeholder={formatDay(deadline.date)}
          label={`${label} milestone name`}
          color="var(--ui-muted-foreground)"
          onSave={(name) => onRenameDeadline(deadline.id, name)}
        />
      ) : (
        <span className="planner-timeline-muted-label" style={{ paddingInline: "var(--pstdio-space-2xs)" }}>
          Unscheduled
        </span>
      )}
      {counts.reviewNeeded > 0 ? (
        <Tooltip content={`${counts.reviewNeeded} tickets need attention · open them`}>
          <Button
            data-size="2xs"
            data-variant="ghost"
            style={{ color: "var(--pstdio-fg-warning, var(--ui-destructive))" }}
            ref={review}
            aria-label={`Open ${counts.reviewNeeded} tickets needing attention in ${label}`}
            onClick={() => {
              if (!review.current) return;
              review.current.focus({ preventScroll: true });
              onReview(deadline?.id ?? null, review.current, toggle.current);
            }}
          >
            <MessageCircleWarning aria-hidden="true" />
            <span className="planner-timeline-label">{counts.reviewNeeded}</span>
          </Button>
        </Tooltip>
      ) : null}
      {complete ? (
        <Tooltip content="Milestone complete">
          <CheckCircle2
            role="img"
            aria-label="Milestone complete"
            tabIndex={0}
            size={15}
            style={{ color: "var(--pstdio-fg-success, var(--ui-muted-foreground))" }}
          />
        </Tooltip>
      ) : null}
      <div
        style={{
          flex: "1",
          minWidth: "16px",
          height: "1px",
          backgroundColor: "var(--ui-border)",
          marginInline: "var(--pstdio-space-md)",
        }}
      />
      {deadline ? <MilestoneEta eta={entry.section.eta} /> : null}
      <Progress entry={entry} />
      {deadline ? <DeleteButton deadlineId={deadline.id} label={label} onDelete={onDelete} /> : null}
    </div>
  );
}
