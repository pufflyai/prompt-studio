import { AlertMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { OperationProgressIndicator } from "./operation-recovery";

export default { title: "UI V1/Workbench/Feedback/Extension command progress" };

export const PublicationProgress = () => {
  const [phase, setPhase] = useState<"idle" | "pending" | "unknown">("idle");
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", width: "36rem", minHeight: "12rem" }}>
      <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
        <SdkButton data-size="sm" disabled={phase !== "idle"} onClick={() => setPhase("pending")}>
          Publish artifact
        </SdkButton>
        <SdkButton data-size="sm" disabled={phase !== "pending"} onClick={() => setPhase("idle")}>
          Confirm publication
        </SdkButton>
        <SdkButton data-size="sm" disabled={phase !== "pending"} onClick={() => setPhase("unknown")}>
          Lose response
        </SdkButton>
      </div>
      {phase === "pending" && <OperationProgressIndicator title="Publish artifact" />}
      {phase === "unknown" && (
        <AlertMessage compact status="error" title="Publish artifact" onClose={() => setPhase("idle")}>
          Publication could not be confirmed. Inspect the artifact before discarding this attempt.
        </AlertMessage>
      )}
    </div>
  );
};
