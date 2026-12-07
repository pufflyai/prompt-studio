import { Tooltip } from "@pstdio/ui";
import { DiffBubble } from "@pstdio/ui/diff";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { TriangleAlert } from "lucide-react";
import type { DashboardWorkspaceDiffSummary } from "@/shared/workspaces/workspace-diff-summary-data";
import { Spinner } from "../../shared/components/spinner";

interface WorkspaceDiffStatusProps {
  workspaceId: string;
  summary?: DashboardWorkspaceDiffSummary | null;
  pending: boolean;
  error?: Error;
  onRetry(): void;
}

export const ExtensionTreeWorkspaceDiffStatus = (props: WorkspaceDiffStatusProps) => {
  const { workspaceId, summary, pending, error, onRetry } = props;
  let state = error ? "error" : "ready";
  if (pending) state = "pending";
  return (
    <span
      data-workspace-diff-id={workspaceId}
      data-workspace-diff-state={state}
      aria-busy={pending}
      className="dashboard-row"
      style={{ gap: "var(--pstdio-space-md)" }}
    >
      {summary ? (
        <DiffBubble additions={summary.additions} deletions={summary.deletions} variant="ghost" size="small" />
      ) : null}
      {pending ? <Spinner aria-label="Loading workspace changes" style={{ fontSize: 12 }} /> : null}
      {error ? (
        <Tooltip content="Workspace changes unavailable">
          <SdkButton
            data-size="xs"
            data-variant="ghost"
            aria-label="Retry workspace changes"
            disabled={pending}
            onClick={(event) => {
              event.stopPropagation();
              onRetry();
            }}
            style={{ color: "var(--ui-destructive)" }}
          >
            <TriangleAlert />
            Retry
          </SdkButton>
        </Tooltip>
      ) : null}
    </span>
  );
};
