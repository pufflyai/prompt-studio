import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { WorkbenchStory } from "../../examples/workbench-story";
import { createWorkbench } from "../../model";

const createFixture = (initialFailure: boolean) => {
  const workbench = createWorkbench();
  let failure = initialFailure;
  let reads = 0;
  const refresh = (fail: boolean) => {
    failure = fail;
    workbench.views.refreshView("navigation");
  };
  workbench.views.registerView({
    id: "navigation",
    title: "Navigation",
    body: {
      kind: "tree",
      getChildren: () => [],
      getHeader: () => [{ id: "header", nodes: [{ id: "search", label: "Search" }] }],
      getFooter: () => [{ id: "footer", nodes: [{ id: "settings", label: "Settings" }] }],
      getBody: () => {
        reads++;
        if (failure) throw new Error("Navigation refresh failed");
        return [{ id: "tools", nodes: [{ id: "notes", label: `Notes ${reads}` }] }];
      },
    },
  });
  workbench.views.registerView({
    id: "guide",
    title: "Navigation recovery",
    body: {
      kind: "react",
      render: () => (
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
          <SdkButton onClick={() => refresh(true)}>Fail refresh</SdkButton>
          <SdkButton onClick={() => refresh(false)}>Restore navigation</SdkButton>
        </div>
      ),
    },
  });
  workbench.modes.registerMode({ id: "project", activate: () => undefined });
  workbench.pages.registerPage({
    id: "guide",
    ref: { kind: "page", extensionId: "preview", id: "guide" },
    modeId: "project",
    path: "",
    main: { kind: "view", view: { kind: "view", id: "guide" }, cardinality: "one" },
    slots: [],
  });
  workbench.shellPlacements.registerPlacement({
    id: "navigation",
    region: "sidenav",
    item: { kind: "view", presence: "fixed", view: { kind: "view", id: "navigation" } },
  });
  workbench.pageLocations.setProject("preview");
  workbench.pageLocations.navigate({ kind: "page", page: { kind: "page", extensionId: "preview", id: "guide" } });
  return workbench;
};
const NavigationRecovery = (props: { initialFailure: boolean }) => {
  const { initialFailure } = props;
  const [workbench] = useState(() => createFixture(initialFailure));
  return <WorkbenchStory workbench={workbench} />;
};
const meta = {
  title: "UI V1/Product/Workbench/Navigation/Tree/Navigation recovery",
  component: NavigationRecovery,
  args: { initialFailure: false },
  fullscreen: true,
} satisfies CanvasMeta<typeof NavigationRecovery>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const FailedRefresh: Story = {
  id: "pstdio-workbench-guides-navigation-recovery--failed-refresh",
};
export const InitialFailure: Story = {
  id: "pstdio-workbench-guides-navigation-recovery--initial-failure",
  args: { initialFailure: true },
};
