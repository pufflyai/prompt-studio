import { ChevronDown, CloudIcon, FolderIcon, GitBranchIcon, LoaderCircle } from "lucide-react";
import { type SessionCompletionStatus, SessionIndicator } from "@/components/primitives/session-indicator";
import { Tooltip } from "@/components/primitives/tooltip";
import "./workspace-badge.css";

interface WorkspaceAttemptStatus {
  name: string;
  color: string;
  description?: string | null;
}

const ATTEMPT_STATUS_COLOR_ALIASES: Record<string, string> = {
  amber: "yellow",
};

const TAG_PALETTES = new Set(["gray", "red", "orange", "yellow", "green", "teal", "blue", "cyan", "purple", "pink"]);

export interface WorkspaceBadgeProps {
  workspaceType: "worktree" | "folder" | "remote";
  initializing?: boolean;
  label?: string;
  shorthand?: string;
  attemptStatus?: WorkspaceAttemptStatus;
  sessionStatus?: SessionCompletionStatus;
  showLeadingSessionIndicator?: boolean;
  diffAdditions?: number;
  diffDeletions?: number;
  hasMultipleWorkspaces?: boolean;
  onClick?: () => void;
  onDropdownClick?: () => void;
  onSessionIndicatorClick?: () => void;
}

const WORKSPACE_TYPE_INDICATORS = {
  folder: { icon: FolderIcon, label: "Project folder" },
  remote: { icon: CloudIcon, label: "Remote workspace" },
  worktree: { icon: GitBranchIcon, label: "Git worktree" },
};

const resolveAttemptStatusColor = (color: string) => {
  if (color.startsWith("#") || color.startsWith("rgb") || color.startsWith("hsl") || color.startsWith("var(")) {
    return color;
  }

  const resolvedColor = ATTEMPT_STATUS_COLOR_ALIASES[color] ?? color;
  if (TAG_PALETTES.has(resolvedColor)) {
    return `var(--pstdio-tag-${resolvedColor})`;
  }

  return resolvedColor;
};

const buildAttemptStatusTooltip = (attemptStatus: WorkspaceAttemptStatus | undefined) => {
  if (!attemptStatus) return null;

  if (attemptStatus.description) {
    return `${attemptStatus.name}: ${attemptStatus.description}`;
  }

  return attemptStatus.name;
};

const LeadingSessionIndicator = (props: {
  sessionStatus?: SessionCompletionStatus;
  onSessionIndicatorClick?: () => void;
}) => {
  const { sessionStatus, onSessionIndicatorClick } = props;

  if (!sessionStatus) {
    return null;
  }

  const sessionTooltip = onSessionIndicatorClick ? "Open latest session" : "Latest session status";

  const indicator = <SessionIndicator status={sessionStatus} boxSize="12px" ariaLabel={sessionTooltip} />;
  return (
    <Tooltip content={sessionTooltip}>
      {onSessionIndicatorClick ? (
        <button
          type="button"
          className="pstdio-workspace-badge-action"
          aria-label={sessionTooltip}
          onClick={(event) => {
            event.stopPropagation();
            onSessionIndicatorClick();
          }}
        >
          {indicator}
        </button>
      ) : (
        <span className="pstdio-workspace-badge-action">{indicator}</span>
      )}
    </Tooltip>
  );
};

const WorkspaceTypeIndicator = (props: {
  workspaceType: WorkspaceBadgeProps["workspaceType"];
  initializing: boolean;
  label?: string;
  shorthand?: string;
}) => {
  const { workspaceType, initializing, label, shorthand } = props;
  const { icon: WorkspaceTypeIcon, label: workspaceTypeLabel } = WORKSPACE_TYPE_INDICATORS[workspaceType];
  const displayLabel = label ?? shorthand;

  return (
    <span className="pstdio-workspace-badge-type">
      <WorkspaceTypeIcon size={14} role="img" aria-label={workspaceTypeLabel} />
      {initializing ? (
        <LoaderCircle
          size={12}
          role="img"
          aria-label="Initializing workspace"
          className="pstdio-workspace-badge-spinner"
        />
      ) : null}
      {displayLabel ? <span className="pstdio-workspace-badge-name">{displayLabel}</span> : null}
    </span>
  );
};

const WorkspaceAttemptStatusIndicator = (props: { attemptStatus?: WorkspaceAttemptStatus }) => {
  const { attemptStatus } = props;

  if (!attemptStatus) {
    return null;
  }

  return (
    <Tooltip content={buildAttemptStatusTooltip(attemptStatus)}>
      <span
        className="pstdio-workspace-badge-status"
        role="img"
        aria-label={`Attempt status ${attemptStatus.name}`}
        data-testid="workspace-attempt-status"
        style={{ backgroundColor: resolveAttemptStatusColor(attemptStatus.color) }}
      />
    </Tooltip>
  );
};

const WorkspaceDiffTotals = (props: { diffAdditions?: number; diffDeletions?: number }) => {
  const { diffAdditions, diffDeletions } = props;

  if (typeof diffAdditions !== "number" || typeof diffDeletions !== "number") {
    return null;
  }

  return (
    <span className="pstdio-workspace-badge-totals">
      <span>+{diffAdditions}</span>
      <span>-{diffDeletions}</span>
    </span>
  );
};

const WorkspaceDropdownTrigger = (props: { hasMultipleWorkspaces: boolean; onDropdownClick?: () => void }) => {
  const { hasMultipleWorkspaces, onDropdownClick } = props;

  if (!hasMultipleWorkspaces) {
    return null;
  }

  return onDropdownClick ? (
    <button
      type="button"
      className="pstdio-workspace-badge-action"
      aria-label="Workspace selector"
      onClick={(event) => {
        event.stopPropagation();
        onDropdownClick();
      }}
    >
      <ChevronDown size={12} aria-hidden />
    </button>
  ) : (
    <ChevronDown size={12} role="img" aria-label="Workspace selector" />
  );
};

export const WorkspaceBadge = (props: WorkspaceBadgeProps) => {
  const {
    workspaceType,
    initializing = false,
    label,
    shorthand,
    attemptStatus,
    sessionStatus,
    showLeadingSessionIndicator = true,
    diffAdditions,
    diffDeletions,
    hasMultipleWorkspaces = false,
    onClick,
    onDropdownClick,
    onSessionIndicatorClick,
  } = props;

  const details = (
    <>
      <WorkspaceTypeIndicator
        workspaceType={workspaceType}
        initializing={initializing}
        label={label}
        shorthand={shorthand}
      />
      <WorkspaceAttemptStatusIndicator attemptStatus={attemptStatus} />
      <WorkspaceDiffTotals diffAdditions={diffAdditions} diffDeletions={diffDeletions} />
    </>
  );
  return (
    <span className="pstdio-workspace-badge" data-testid="workspace-badge">
      {showLeadingSessionIndicator ? (
        <LeadingSessionIndicator sessionStatus={sessionStatus} onSessionIndicatorClick={onSessionIndicatorClick} />
      ) : null}
      {onClick ? (
        <button
          className="pstdio-workspace-badge-content pstdio-workspace-badge-action"
          type="button"
          aria-label={label ?? shorthand ?? "Open workspace"}
          onClick={(event) => {
            event.stopPropagation();
            onClick();
          }}
        >
          {details}
        </button>
      ) : (
        <span className="pstdio-workspace-badge-content">{details}</span>
      )}
      <WorkspaceDropdownTrigger hasMultipleWorkspaces={hasMultipleWorkspaces} onDropdownClick={onDropdownClick} />
    </span>
  );
};
