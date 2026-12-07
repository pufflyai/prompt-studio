import { ScrollArea, Switch } from "@pstdio/ui";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchIcon } from "../../../shell/shared/icon";

// A contributor-owned custom settings view. The workbench renders it verbatim — it is
// NOT schema-driven. Stands in for a mounted extension webview/view.
export const CustomSettingsPanel = () => {
  const [telemetry, setTelemetry] = useState(true);
  const [experiments, setExperiments] = useState(false);

  return (
    <ScrollArea
      contentProps={{
        style: {
          padding: "var(--pstdio-space-lg)",
          display: "flex",
          flexDirection: "column",
          gap: "var(--pstdio-space-lg)",
        },
      }}
      style={{ height: "100%", minHeight: 0 }}
    >
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <WorkbenchIcon name="FlaskConical" size={18} />
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            Lab settings
          </p>
        </div>
        <p
          className="dashboard-text-small"
          style={{ fontWeight: 400, color: "var(--ui-muted-foreground)", maxWidth: "640px" }}
        >
          A fully custom panel rendered by the contributing extension.
        </p>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
          <Badge tone="neutral">custom component</Badge>
          <Badge tone="outline">extension-lab</Badge>
        </div>
      </div>

      <div
        style={{
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          borderRadius: "var(--ui-radius)",
          padding: "var(--pstdio-space-xl)",
          maxWidth: "640px",
        }}
      >
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
              <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
                Usage telemetry
              </p>
              <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                Share anonymized lab usage with the extension author.
              </p>
            </div>
            <Switch checked={telemetry} onCheckedChange={(event) => setTelemetry(event.checked)} />
          </div>

          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
            <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
              <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
                Experimental features
              </p>
              <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                Opt into in-development lab tools.
              </p>
            </div>
            <Switch checked={experiments} onCheckedChange={(event) => setExperiments(event.checked)} />
          </div>

          <SdkButton
            data-size="sm"
            data-variant="outline"
            onClick={() => setExperiments(false)}
            style={{ width: "fit-content" }}
          >
            <WorkbenchIcon name="RotateCcw" />
            Reset experiments
          </SdkButton>
        </div>
      </div>
    </ScrollArea>
  );
};
