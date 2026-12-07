// Draw a milestone header as one line: toggle, editable name, status icons, a rule to the progress bar, and delete.
import { Box, Icon, IconButton, Text, useRecipe } from "@chakra-ui/react";
import { psTheme, Tooltip } from "@pstdio/ui";
import { CheckCircle2, ChevronsDownUp, ChevronsUpDown, MessageCircleWarning, Trash2 } from "lucide-react";
import { useRef, useState } from "react";
import { isComplete } from "../model/filter";
import { statusProgress } from "../model/status-progress";
import { formatDay } from "./flags";
import { InlineText } from "./inline-edit";
import { MilestoneEta } from "./milestone-eta";
import type { PlanViewProps, ViewSection } from "./plan-view";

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
      <Box
        role="progressbar"
        aria-label="Milestone progress"
        aria-valuemin={0}
        aria-valuemax={total || 1}
        aria-valuenow={done}
        aria-valuetext={summary}
        display="flex"
        tabIndex={0}
        w="64px"
        h="4px"
        bg="bg.emphasized"
        borderRadius="0"
        overflow="hidden"
        flexShrink="0"
      >
        {groups.map(({ id, name, color, count }) => (
          <Box
            key={id ?? "no-status"}
            aria-hidden="true"
            title={`${name}: ${count}`}
            w={`${(count / total) * 100}%`}
            h="full"
            bg={color}
          />
        ))}
      </Box>
    </Tooltip>
  );
}

// Deleting asks for a second click, so a stray click cannot remove a milestone.
function DeleteButton(props: { deadlineId: string; label: string } & Pick<Props, "onDelete">) {
  const { deadlineId, label, onDelete } = props;
  const button = useRecipe({ recipe: psTheme.getRecipe("button") });
  const [confirming, setConfirming] = useState(false);
  return (
    <Tooltip content={confirming ? "Click again to delete; its tickets become unscheduled" : "Delete milestone"}>
      <IconButton
        size="2xs"
        css={button({ variant: "destructive-ghost", size: "2xs" })}
        aria-label={confirming ? `Confirm deleting ${label}` : `Delete ${label}`}
        onBlur={() => setConfirming(false)}
        onMouseLeave={() => setConfirming(false)}
        onClick={() => (confirming ? onDelete(deadlineId) : setConfirming(true))}
      >
        <Icon as={Trash2} />
      </IconButton>
    </Tooltip>
  );
}

export function SectionHeader(props: Props) {
  const { entry, onToggle, onDelete, onRenameDeadline, onReview } = props;
  const toggle = useRef<HTMLButtonElement>(null);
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
        <IconButton
          size="2xs"
          variant="ghost"
          color="fg.subtle"
          ref={toggle}
          aria-label={`${entry.collapsed ? "Expand" : "Collapse"} ${label}`}
          onClick={() => onToggle(deadline?.id ?? null)}
        >
          <Icon as={entry.collapsed ? ChevronsUpDown : ChevronsDownUp} />
        </IconButton>
      </Tooltip>
      {deadline ? (
        <InlineText
          value={deadline.name ?? ""}
          placeholder={formatDay(deadline.date)}
          label={`${label} milestone name`}
          color="fg.muted"
          onSave={(name) => onRenameDeadline(deadline.id, name)}
        />
      ) : (
        <Text textStyle="label/S/medium" color="fg.muted" px="2xs">
          Unscheduled
        </Text>
      )}
      {counts.reviewNeeded > 0 ? (
        <Tooltip content={`${counts.reviewNeeded} tickets need attention · open them`}>
          <IconButton
            size="2xs"
            variant="ghost"
            color="orange.fg"
            aria-label={`Open ${counts.reviewNeeded} tickets needing attention in ${label}`}
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              onReview(deadline?.id ?? null, event.currentTarget, toggle.current);
            }}
          >
            <Icon as={MessageCircleWarning} />
            <Text textStyle="label/XS/medium">{counts.reviewNeeded}</Text>
          </IconButton>
        </Tooltip>
      ) : null}
      {complete ? (
        <Tooltip content="Milestone complete">
          <Box role="img" aria-label="Milestone complete" tabIndex={0} display="flex" color="green.fg">
            <Icon as={CheckCircle2} boxSize="15px" />
          </Box>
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
