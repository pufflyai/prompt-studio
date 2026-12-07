import { Button as SdkButton } from "@ui-sdk/react/button";
import { type ReactNode, useEffect, useState } from "react";
import { BusyButton } from "../../../shared/components/busy-button";
import { createWorkbench } from "../../../workbench/model";
import { WorkbenchThemeProvider } from "../../../workbench/shell/theme/workbench-theme-provider";
import { Workbench } from "../../../workbench/shell/workbench/workbench";
import { createDesktopUpgrade, DesktopUpgradeConfirmation } from "../desktop-upgrade";

export default {
  title: "UI V1/Product/Desktop/Upgrade",
  fullscreen: true,
  decorators: [
    (Story: () => ReactNode) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
};

export const UpgradeEntryPoints = () => {
  const [state, setState] = useState<"current" | "downloading" | "ready" | "installed">("current");
  const [workbench] = useState(() => createWorkbench());
  const [upgrade] = useState(
    () =>
      createDesktopUpgrade({
        restartToInstallUpdate: async () => setState("installed"),
      })!,
  );
  useEffect(() => {
    upgrade.update(state === "ready" ? { version: "0.49.0" } : null);
    if (state !== "downloading") return;
    const completeDownload = setTimeout(() => setState("ready"), 3000);
    return () => clearTimeout(completeDownload);
  }, [state, upgrade]);

  return (
    <div style={{ height: "100%", minHeight: "20rem" }}>
      <DesktopUpgradeConfirmation workbench={workbench} upgrade={upgrade} />
      <Workbench
        workbench={workbench}
        titleBar={
          <header
            className="dashboard-row"
            style={{ padding: "var(--pstdio-space-lg)", gap: "var(--pstdio-space-lg)" }}
          >
            <BusyButton
              onClick={() => {
                if (state === "current") setState("downloading");
              }}
              data-size="sm"
              data-variant="ghost"
              busy={state === "downloading"}
              busyLabel="Downloading update…"
            >
              Check for Updates…
            </BusyButton>
            <SdkButton data-size="sm" data-variant="outline" onClick={() => setState("downloading")}>
              Simulate automatic check
            </SdkButton>
            <p>{state === "installed" ? "Prompt Studio 0.49.0 is running" : "Prompt Studio 0.48.0 is running"}</p>
          </header>
        }
      />
    </div>
  );
};
