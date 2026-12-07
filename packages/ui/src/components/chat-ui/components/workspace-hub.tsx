import { Spinner, Text } from "@chakra-ui/react";
import { AlertTriangle } from "lucide-react";
import type { ReactNode } from "react";
import { Tooltip } from "@/components/primitives/tooltip";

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
        <Spinner size="xs" color="fg.muted" />
        <Text textStyle="label/XS/regular" color="fg.muted" truncate>
          {statusLabel ?? "Setting up workspace..."}
        </Text>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)", minWidth: 0 }}>
        <AlertTriangle size={14} color="var(--chakra-colors-fg-error)" />
        <Tooltip content={statusLabel ?? "Workspace setup failed"}>
          <Text textStyle="label/XS/regular" color="fg.error" truncate>
            {statusLabel ?? "Workspace setup failed"}
          </Text>
        </Tooltip>
      </div>
    );
  }

  // Ready: the diff counts take the slot, and only when there is something to show.
  if (additions <= 0 && deletions <= 0) return null;

  return (
    <div className="pstdio-row" style={{ gap: "var(--pstdio-space-xs)" }}>
      <Text textStyle="label/XS/medium" color="fg.success">
        +{additions}
      </Text>
      <Text textStyle="label/XS/medium" color="fg.error">
        −{deletions}
      </Text>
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
