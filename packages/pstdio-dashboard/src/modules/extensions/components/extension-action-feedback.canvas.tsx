import { Button as SdkButton } from "@ui-sdk/react/button";
import { Download } from "lucide-react";
import { useState } from "react";
import { ExtensionActionButton } from "./extension-action-button";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionUpgradeProgress } from "./extension-upgrade-progress";

export default { title: "UI V1/ProjectSettings/Extension action feedback" };
const feedbackError = (status: ExtensionActionState["status"], conflict: boolean) => {
  if (status !== "error") return undefined;
  return conflict ? "This extension has local changes and could not be updated." : "Registry unavailable";
};
export const UpgradeFeedback = () => {
  const [status, setStatus] = useState<ExtensionActionState["status"] | undefined>("running");
  const [install, setInstall] = useState(false);
  const [needsReview, setNeedsReview] = useState(false);
  const [completed, setCompleted] = useState(1);
  const [showBatch, setShowBatch] = useState(true);
  const conflict = !install && needsReview && status === "error";
  const labels = {
    queued: "Waiting",
    running: install ? "Installing" : "Upgrading",
    error: install ? "Install failed" : "Upgrade failed",
  };
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)" }}>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
        {(["queued", "running", "error"] as const).map((value) => (
          <SdkButton key={value} onClick={() => setStatus(value)}>
            {value}
          </SdkButton>
        ))}
        <SdkButton onClick={() => setStatus(undefined)}>Idle</SdkButton>
        <SdkButton
          onClick={() => {
            setNeedsReview((value) => !value);
            setStatus("error");
            setInstall(false);
          }}
        >
          Toggle conflict
        </SdkButton>
        <SdkButton onClick={() => setInstall((value) => !value)}>Toggle fresh install</SdkButton>
        <SdkButton
          onClick={() => {
            setShowBatch(true);
            setCompleted((value) => (value + 1) % 4);
          }}
        >
          Advance batch
        </SdkButton>
      </div>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
          Extensions
        </p>
        <ExtensionUpgradeProgress
          batch={
            showBatch && (completed < 3 || status === "error")
              ? {
                  ids: ["planner", "notes", "tickets"],
                  completed,
                  failed: status === "error" && !conflict ? 1 : 0,
                  reviewRequired: Number(conflict),
                  running: completed < 3,
                }
              : undefined
          }
          onUpgrade={() => {
            setShowBatch(true);
            setCompleted(0);
          }}
          onDismiss={() => setShowBatch(false)}
          upgradeCount={conflict ? 0 : 3}
        />
      </div>
      <div
        className="dashboard-row"
        style={{
          gap: "var(--pstdio-space-xl)",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          paddingBlock: "var(--pstdio-space-lg)",
        }}
      >
        <div className="dashboard-stack" style={{ gap: 0, flex: "1" }}>
          <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
            {install ? "Pi" : "Project Planner"}
          </p>
          <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
            {install ? "Available extension" : "Installed extension"}
          </p>
        </div>
        <ExtensionActionButton
          size="2xs"
          icon={install ? <Download /> : undefined}
          action={
            status
              ? {
                  status,
                  needsReview: conflict,
                  label: conflict ? "Update paused" : labels[status],
                  error: feedbackError(status, conflict),
                }
              : undefined
          }
          onAction={() => setStatus("running")}
          onRetry={() => setStatus("running")}
          onDismiss={() => setStatus(undefined)}
        >
          {install ? "Install" : "Upgrade"}
        </ExtensionActionButton>
      </div>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)", justifyContent: "space-between" }}>
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          Notes
        </p>
        <ExtensionActionButton size="2xs" action={{ status: "queued", label: "Waiting" }}>
          Upgrade
        </ExtensionActionButton>
      </div>
    </div>
  );
};

export const InstallOutcomeUnconfirmed = () => (
  <div
    className="dashboard-stack"
    style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)", alignItems: "flex-start" }}
  >
    <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
      Notes
    </p>
    <ExtensionActionButton
      size="sm"
      action={{
        status: "error",
        label: "Outcome unconfirmed",
        error: "Inspect Extensions or discard this attempt in System activity.",
        retryable: false,
      }}
      onRetry={() => {}}
      onDismiss={() => {}}
    >
      Install
    </ExtensionActionButton>
  </div>
);
