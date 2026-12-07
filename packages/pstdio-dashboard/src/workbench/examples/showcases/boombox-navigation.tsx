import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { WorkbenchCore } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { useWorkbenchArrangement } from "../../shell/workbench/use-workbench-arrangement";

export const BoomboxNav = () => (
  <div
    className="dashboard-row"
    style={{
      gap: "var(--ui-spacing)",
      height: "100%",
      paddingInline: "var(--pstdio-space-xl)",
      justifyContent: "space-between",
    }}
  >
    <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
      <div
        style={{
          width: "calc(var(--ui-spacing) * 7)",
          height: "calc(var(--ui-spacing) * 7)",
          borderRadius: "9999px",
          backgroundColor: "var(--ui-primary)",
          display: "grid",
          placeItems: "center",
        }}
      >
        <WorkbenchIcon name="Radio" color="fg.button.primary.default" />
      </div>
      <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
        Boombox
      </p>
    </div>
    <div className="dashboard-row" style={{ gap: "var(--ui-spacing)" }}>
      <SdkButton aria-label="Notifications" data-size="xs" data-variant="ghost">
        <WorkbenchIcon name="Bell" />
      </SdkButton>
      <Badge tone="primary">Ari</Badge>
    </div>
  </div>
);

const railItems = [
  { label: "Home", icon: "Home" },
  { label: "Search", icon: "Search" },
  { label: "Your library", icon: "Library" },
  { label: "Liked songs", icon: "Heart" },
];

export const BoomboxRail = ({ workbench }: { workbench: WorkbenchCore }) => {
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
            borderRadius: "9999px",
            backgroundColor: "var(--ui-primary)",
            display: "grid",
            placeItems: "center",
          }}
        >
          <WorkbenchIcon name="Radio" color="fg.button.primary.default" size={18} />
        </div>
        {railItems.map((item, index) => (
          <SdkButton
            key={item.label}
            aria-label={item.label}
            aria-current={index === 2 ? "page" : undefined}
            data-size="sm"
            data-variant={index === 2 ? "subtle" : "ghost"}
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
          AP
        </p>
      </div>
    </div>
  );
};
