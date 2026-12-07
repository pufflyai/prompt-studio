import { Button as SdkButton } from "@ui-sdk/react/button";
import type { WorkbenchCore } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { useWorkbenchArrangement } from "../../shell/workbench/use-workbench-arrangement";

const workspaceItems = [
  { icon: "Inbox", label: "Inbox", count: "4" },
  { icon: "ListTodo", label: "My issues", count: "7" },
  { icon: "Layers3", label: "Projects", count: "3" },
];

const railItems = [
  { label: "Workspace", icon: "PanelLeft" },
  { label: "Search", icon: "Search" },
  { label: "Create issue", icon: "Plus" },
  { label: "Notifications", icon: "Bell" },
];

export const ZiplineRail = ({ workbench }: { workbench: WorkbenchCore }) => {
  const { activity } = useWorkbenchArrangement(workbench);
  const direction = activity === "top" || activity === "bottom" ? "row" : "column";
  return (
    <div
      className="dashboard-row"
      style={{
        flexDirection: direction,
        gap: "var(--ui-spacing)",
        height: "100%",
        width: "100%",
        padding: "var(--pstdio-space-lg)",
        justifyContent: "space-between",
      }}
    >
      <div className="dashboard-row" style={{ flexDirection: direction, gap: "var(--pstdio-space-lg)" }}>
        <div
          style={{
            width: "calc(var(--ui-spacing) * 9)",
            height: "calc(var(--ui-spacing) * 9)",
            borderRadius: "var(--ui-radius)",
            backgroundColor: "var(--ui-primary)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <WorkbenchIcon name="Zap" color="fg.button.primary.default" />
        </div>
        {railItems.map((item, index) => (
          <SdkButton
            key={item.label}
            aria-label={item.label}
            data-size="sm"
            data-variant={index === 0 ? "subtle" : "ghost"}
            data-dashboard-icon-button=""
          >
            <WorkbenchIcon name={item.icon} />
          </SdkButton>
        ))}
      </div>
      <div
        style={{
          width: "calc(var(--ui-spacing) * 8)",
          height: "calc(var(--ui-spacing) * 8)",
          borderRadius: "9999px",
          backgroundColor: "var(--ui-muted)",
          display: "grid",
          placeItems: "center",
        }}
      >
        <p className="dashboard-text-caption" style={{ fontWeight: 600 }}>
          MC
        </p>
      </div>
    </div>
  );
};

export const WorkspaceNav = () => (
  <div
    className="dashboard-stack"
    style={{ gap: "var(--pstdio-space-2xl)", height: "100%", padding: "var(--pstdio-space-lg)" }}
  >
    <div
      className="dashboard-row"
      style={{
        gap: "var(--ui-spacing)",
        paddingInline: "var(--pstdio-space-lg)",
        paddingBlock: "var(--pstdio-space-md)",
        justifyContent: "space-between",
      }}
    >
      <div className="dashboard-stack" style={{ gap: 0 }}>
        <p className="dashboard-text-small" style={{ fontWeight: 600 }}>
          Northstar
        </p>
        <p className="dashboard-text-caption" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
          Product workspace
        </p>
      </div>
      <WorkbenchIcon name="ChevronsUpDown" color="fg.muted" size={13} />
    </div>
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
      <p
        className="dashboard-label-caption"
        style={{ paddingInline: "var(--pstdio-space-lg)", color: "var(--ui-muted-foreground)" }}
      >
        WORKSPACE
      </p>
      {workspaceItems.map((item, index) => (
        <SdkButton
          key={item.label}
          data-variant={index === 1 ? "subtle" : "ghost"}
          data-size="sm"
          style={{ justifyContent: "flex-start" }}
        >
          <WorkbenchIcon name={item.icon} />
          {item.label}
          <p
            className="dashboard-text-caption"
            style={{ marginInlineStart: "auto", color: "var(--ui-muted-foreground)", fontWeight: 400 }}
          >
            {item.count}
          </p>
        </SdkButton>
      ))}
    </div>
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
      <p
        className="dashboard-label-caption"
        style={{ paddingInline: "var(--pstdio-space-lg)", color: "var(--ui-muted-foreground)" }}
      >
        TEAMS
      </p>
      {["Product", "Platform", "Design", "Growth"].map((team) => (
        <SdkButton key={team} data-variant="ghost" data-size="sm" style={{ justifyContent: "flex-start" }}>
          <div
            style={{
              width: "calc(var(--ui-spacing) * 3)",
              height: "calc(var(--ui-spacing) * 3)",
              borderRadius: "var(--ui-radius)",
              backgroundColor: "var(--ui-primary)",
            }}
          />
          {team}
        </SdkButton>
      ))}
    </div>
    <SdkButton data-variant="ghost" data-size="sm" style={{ marginTop: "auto", justifyContent: "flex-start" }}>
      <WorkbenchIcon name="Settings" />
      Workspace settings
    </SdkButton>
  </div>
);
