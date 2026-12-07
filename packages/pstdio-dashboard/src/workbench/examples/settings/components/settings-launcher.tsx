import { Button as SdkButton } from "@ui-sdk/react/button";
import type { WorkbenchPanelRenderInput } from "../../../model";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "../../../shell/settings/settings-module";
import { WorkbenchIcon } from "../../../shell/shared/icon";

// The settings surface is a modal overlay; closing it leaves the main region empty.
// This landing widget gives the lesson a way back in by re-running the built-in
// open command — no need to know the overlay widget id.
export const SettingsLauncher = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;

  return (
    <div
      className="dashboard-row"
      style={{ justifyContent: "center", height: "100%", minHeight: 0, padding: "var(--pstdio-space-2xl)" }}
    >
      <div
        className="dashboard-stack"
        style={{ gap: "var(--pstdio-space-xl)", alignItems: "center", maxWidth: "420px", textAlign: "center" }}
      >
        <WorkbenchIcon name="Settings" size={28} />
        <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
          Settings
        </p>
        <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          The settings surface opens as a modal overlay. Close it any time — reopen it from here.
        </p>
        <SdkButton onClick={() => void input.workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID)}>
          <WorkbenchIcon name="Settings" />
          Open settings
        </SdkButton>
      </div>
    </div>
  );
};
