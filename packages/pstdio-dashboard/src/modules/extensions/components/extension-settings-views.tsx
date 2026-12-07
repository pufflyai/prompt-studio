import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchPanelRenderInput } from "../../../workbench/model";
import { WorkbenchWidgetHost } from "../../../workbench/shell/region/widget-host";

interface ExtensionSettingsViewsProps {
  input: WorkbenchPanelRenderInput;
  panels: DashboardExtensionMetadata["settingsPanels"];
}

export function ExtensionSettingsViews(props: ExtensionSettingsViewsProps) {
  const { input, panels } = props;
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-2xl)" }}>
      {panels.map((panel) => (
        <div key={panel.id} style={{ minHeight: 0, display: "flex" }}>
          <WorkbenchWidgetHost
            workbench={input.workbench}
            placement={{
              widgetId: `${input.instance.instanceId}:${panel.id}`,
              contributionId: panel.id,
              viewId: `${panel.view.extensionId}.view.${panel.view.id}`,
              ownerId: panel.extensionId,
            }}
          />
        </div>
      ))}
    </div>
  );
}
