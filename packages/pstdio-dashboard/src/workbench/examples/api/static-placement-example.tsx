import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench, type WorkbenchPanelRenderInput } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../shell/workbench/workbench";

const placementId = "guide.static-placement";
const openPlacement = (workbench: WorkbenchPanelRenderInput["workbench"]) =>
  workbench.navigation.openPanel({ panel: { kind: "shell-placement", id: placementId } });
const StaticPlacement = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const currentKey = input.instance.placementIdentity?.instanceKey ?? "default";
  const [openCount, setOpenCount] = useState(1);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)" }}>
      <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
        Static placement
      </p>
      <p style={{ color: "var(--ui-muted-foreground)" }}>
        A static placement has one instance. Opening it again selects that instance.
      </p>
      <SdkButton
        data-size="sm"
        onClick={() => {
          void openPlacement(input.workbench);
          setOpenCount((count) => count + 1);
        }}
        style={{ alignSelf: "flex-start" }}
      >
        Open again
      </SdkButton>
      <p>
        Instance key: <code>{currentKey}</code>
      </p>
      <p>
        Open calls handled by this one instance: <code>{openCount}</code>
      </p>
    </div>
  );
};
const createStaticPlacementWorkbench = () => {
  const workbench = createWorkbench();
  workbench.views.registerView({
    id: "guide.static-view",
    title: "Static placement",
    body: {
      kind: "react",
      render: (input) => <StaticPlacement input={input} />,
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: placementId,
    item: {
      kind: "view",
      presence: "closed",
      view: {
        kind: "view",
        id: "guide.static-view",
      },
    },
    region: "main",
  });
  void openPlacement(workbench);
  return workbench;
};
export const StaticPlacementExample = () => {
  const [workbench] = useState(createStaticPlacementWorkbench);
  return (
    <WorkbenchThemeProvider>
      <div
        style={{
          height: "480px",
          minHeight: "360px",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          overflow: "hidden",
        }}
      >
        <Workbench workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};
