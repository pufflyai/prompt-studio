import { resourceKey } from "@pstdio/sdk/extensions";
import { ResizableSplitLayout, SettingsNavigationSkeleton } from "@pstdio/ui";
import type { PreferenceScope, SettingsRegistry, WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchTreeView } from "../../renderers/tree/tree-view";
import { WorkbenchIcon } from "../shared/icon";
import { SettingsLeaveWarning } from "./settings-leave-warning";
import { SettingsSurfacePanel } from "./settings-surface-panel";
import { useSettingsRevision } from "./use-settings-revision";
export interface SettingsOverlayProps {
  input: WorkbenchPanelRenderInput;
  settings: SettingsRegistry;
  navTreeId: string;
  title: string;
  resolveScopeId?: (scope: PreferenceScope) => string | undefined;
}
// The settings surface rendered inside the overlay dialog: a titled header bar,
// then a full-height resizable nav on the left and the dispatching panel on the
// right. Nav clicks execute the settings command, which re-opens this singleton
// overlay with the new resource — selection stays resource-driven and the dialog
// never closes mid-navigation.
export const SettingsOverlay = (props: SettingsOverlayProps) => {
  const { input, settings, navTreeId, title, resolveScopeId } = props;
  useSettingsRevision(settings);
  const resource = input.instance.resource;
  const nav = (
    <div
      style={{
        height: "100%",
        minHeight: 0,
        minWidth: 0,
        width: "100%",
        backgroundColor: "var(--pstdio-surface-subtle)",
      }}
    >
      <WorkbenchTreeView
        loadingContent={<SettingsNavigationSkeleton />}
        workbench={input.workbench}
        treeViewId={navTreeId}
        activeNodeId={resourceKey(resource)}
      />
    </div>
  );
  const content = (
    <div style={{ flex: "1", height: "100%", minHeight: 0, minWidth: 0 }}>
      <SettingsSurfacePanel
        key={resourceKey(resource)}
        input={input}
        settings={settings}
        resolveScopeId={resolveScopeId}
      />
    </div>
  );
  return (
    <div
      className="dashboard-stack"
      style={{ position: "absolute", inset: 0, minHeight: 0, minWidth: 0, overflow: "hidden" }}
    >
      <SettingsLeaveWarning workbench={input.workbench} />
      <div
        className="dashboard-row"
        style={{
          backgroundColor: "var(--pstdio-surface-subtle)",
          borderBottomWidth: "1px",
          borderBottomStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          flexShrink: "0",
          gap: "calc(var(--ui-spacing) * 2)",
          height: "calc(var(--ui-spacing) * 12)",
          paddingInline: "calc(var(--ui-spacing) * 3.5)",
          paddingRight: "calc(var(--ui-spacing) * 12)",
        }}
      >
        <div style={{ color: "var(--ui-primary)", display: "inline-flex" }}>
          <WorkbenchIcon name="settings" size={16} />
        </div>
        <p className="dashboard-label-small" style={{ fontWeight: 600 }}>
          {title}
        </p>
      </div>
      <div style={{ flex: "1", minHeight: 0, minWidth: 0, position: "relative", overflow: "hidden" }}>
        <ResizableSplitLayout
          position="absolute"
          inset="0"
          minH="0"
          minW="0"
          resizableSide="left"
          resizablePanel={nav}
          contentPanel={content}
          defaultSizePx={200}
          minSizePx={180}
          maxSizePx={280}
          contentMinSizePx={360}
          collapsible={false}
          resizeLabel="Resize settings navigation"
          separator="line"
        />
      </div>
    </div>
  );
};
