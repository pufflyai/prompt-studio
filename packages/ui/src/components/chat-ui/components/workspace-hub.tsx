import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import "./composer-workspace-controls.css";

type WorkspaceHubStatus = "ready" | "loading" | "error";

interface ChatWorkspaceHubProps {
  /** Workspace identity/selector shown at the start of the header (e.g. GitBranch + name). */
  workspaceControl?: ReactNode;
  additions: number;
  deletions: number;
  /** Icon-only action that opens the workspace resource. */
  action?: ReactNode;
  /** Provider creation fields live inside this workspace frame. */
  options?: ReactNode;
  status?: WorkspaceHubStatus;
  statusLabel?: string;
}

const HubStatus = (props: {
  status: WorkspaceHubStatus;
  statusLabel?: string;
  additions: number;
  deletions: number;
}) => {
  const { status, statusLabel, additions, deletions } = props;

  if (status === "loading") {
    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0 }}>
        <span className="pstdio-composer-workspace-loading" aria-hidden />
        <span className="pstdio-composer-workspace-label pstdio-composer-workspace-status" role="status">
          {statusLabel ?? "Setting up workspace..."}
        </span>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0 }}>
        <AlertTriangle size={14} color="var(--pstdio-fg-error)" aria-hidden />
        <Tooltip content={statusLabel ?? "Workspace setup failed"}>
          <span className="pstdio-composer-workspace-label" style={{ color: "var(--pstdio-fg-error)" }}>
            {statusLabel ?? "Workspace setup failed"}
          </span>
        </Tooltip>
      </div>
    );
  }

  // Ready: the diff counts take the slot, and only when there is something to show.
  if (additions <= 0 && deletions <= 0) return null;

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)" }}>
      <span className="pstdio-composer-workspace-label" style={{ color: "var(--pstdio-fg-success)" }}>
        +{additions}
      </span>
      <span className="pstdio-composer-workspace-label" style={{ color: "var(--pstdio-fg-error)" }}>
        −{deletions}
      </span>
    </div>
  );
};

/**
 * Workspace hub header: the frame the session sits in. The identity is always present;
 * the slot beside it carries the diff counts, or the setup status while the workspace is
 * being created or has failed. The open action recedes during setup.
 */
export const ChatWorkspaceHub = (props: ChatWorkspaceHubProps) => {
  const { workspaceControl, additions, deletions, action, options, status = "ready", statusLabel } = props;

  return (
    <div className="pstdio-flex" style={{ flexDirection: "column", gap: "var(--pstdio-space-md)", minWidth: 0 }}>
      <div
        className="pstdio-flex"
        style={{
          alignItems: "center",
          justifyContent: "space-between",
          gap: "var(--pstdio-space-lg)",
          minWidth: 0,
          paddingLeft: "var(--pstdio-space-md)",
          paddingRight: "var(--pstdio-space-xs)",
          paddingBlock: "var(--pstdio-space-xs)",
        }}
      >
        <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", minWidth: 0 }}>
          {workspaceControl}
          {action ? (
            <div className="pstdio-flex" style={{ flexShrink: "0" }}>
              {action}
            </div>
          ) : null}
          <HubStatus status={status} statusLabel={statusLabel} additions={additions} deletions={deletions} />
        </div>
      </div>
      {options}
    </div>
  );
};
