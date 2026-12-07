import type { WorkbenchCore } from "../../model";
import { WorkbenchIcon } from "../../shell/shared/icon";
import { kilnObjects } from "./kiln-data";
import { usePageSelection } from "./showcase-store";

export const KilnNav = () => (
  <div
    className="dashboard-row"
    style={{ gap: "var(--pstdio-space-xl)", height: "100%", paddingInline: "var(--pstdio-space-xl)" }}
  >
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
      <div
        style={{
          width: "calc(var(--ui-spacing) * 7)",
          height: "calc(var(--ui-spacing) * 7)",
          borderRadius: "var(--ui-radius)",
          backgroundColor: "var(--ui-primary)",
          display: "grid",
          placeItems: "center",
        }}
      >
        <WorkbenchIcon name="Box" color="fg.button.primary.default" />
      </div>
      <p className="dashboard-label-subtitle" style={{ fontWeight: 600 }}>
        Kiln
      </p>
    </div>
    <div
      style={{
        height: "calc(var(--ui-spacing) * 4)",
        borderLeftWidth: "1px",
        borderLeftStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
      }}
    />
    <p className="dashboard-text-small" style={{ fontWeight: 500 }}>
      Clay Study
    </p>
  </div>
);

export const KilnStatus = (props: { workbench: WorkbenchCore }) => {
  const { workbench } = props;
  const selectedId = usePageSelection(workbench);
  const selected = kilnObjects.find((object) => object.id === selectedId) ?? kilnObjects[0];
  return (
    <div
      className="dashboard-row"
      style={{ gap: "var(--pstdio-space-xl)", height: "100%", paddingInline: "var(--pstdio-space-lg)" }}
    >
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)" }}>
        <WorkbenchIcon name={selected.icon} size={12} />
        <p className="dashboard-text-caption" style={{ fontWeight: 400 }}>
          {selected.name}
        </p>
      </div>
      <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
        4 objects
      </p>
      <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
        Drag to orbit · Scroll to zoom
      </p>
    </div>
  );
};
