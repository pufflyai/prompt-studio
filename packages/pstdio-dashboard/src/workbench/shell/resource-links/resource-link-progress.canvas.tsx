import { ListRow } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { ResourceLinkProgress } from "./resource-link-progress";

export default { title: "UI V1/Product/Workbench/Resource links/Link changes" };

export const LinkChangeFeedback = () => {
  const [state, setState] = useState<"idle" | "pending" | "unconfirmed">("idle");
  return (
    <WorkbenchThemeProvider>
      <div
        className="dashboard-stack"
        style={{
          gap: "calc(var(--ui-spacing) * 3)",
          padding: "calc(var(--ui-spacing) * 4)",
          maxWidth: "var(--pstdio-space-xl)",
        }}
      >
        <ResourceLinkProgress pending={state === "pending"} unconfirmed={state === "unconfirmed"} />
        <ListRow label="Build notes" description="Outgoing · context" />
        {state === "idle" && <ListRow label="Implementation workspace" description="Outgoing · source" />}
        <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
          <SdkButton onClick={() => setState("pending")}>Remove link</SdkButton>
          <SdkButton onClick={() => setState("unconfirmed")}>Lose response</SdkButton>
          <SdkButton onClick={() => setState("idle")}>Reset</SdkButton>
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
