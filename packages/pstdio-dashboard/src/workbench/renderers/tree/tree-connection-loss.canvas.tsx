import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { PstdioConnectionError } from "@pstdio/sdk/client";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { WorkbenchConnectionProvider } from "../workbench-connection-provider";
import { WorkbenchTreeView } from "./tree-view";

const createFixture = (initialFailure?: Error) => {
  const workbench = createWorkbench();
  let failure = initialFailure;
  let publishPartial = false;
  workbench.views.registerView({
    id: "connection-navigation",
    title: "Navigation",
    body: {
      kind: "tree",
      getChildren: () => [],
      getBody: (ctx) => {
        if (publishPartial) ctx?.onProgress?.([]);
        if (failure) throw failure;
        return [{ id: "tools", nodes: [{ id: "notes", label: "Notes" }] }];
      },
    },
  });
  return {
    workbench,
    refresh(error?: Error, partial = false) {
      failure = error;
      publishPartial = partial;
      workbench.views.refreshView("connection-navigation");
    },
    restore() {
      failure = undefined;
    },
  };
};
interface NavigationConnectionProps {
  initiallyUnavailable?: boolean;
  initiallyConnected?: boolean;
}
const NavigationConnection = (props: NavigationConnectionProps) => {
  const { initiallyUnavailable = false, initiallyConnected = true } = props;
  const [fixture] = useState(() =>
    createFixture(initiallyUnavailable ? new PstdioConnectionError(new TypeError("Failed to fetch")) : undefined),
  );
  const [connected, setConnected] = useState(initiallyConnected);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", height: "var(--pstdio-space-xl)" }}>
      <SdkButton onClick={() => fixture.refresh(new PstdioConnectionError(new TypeError("Failed to fetch")))}>
        Drop response
      </SdkButton>
      <SdkButton onClick={() => setConnected(false)}>Disconnect</SdkButton>
      <SdkButton onClick={() => fixture.refresh(new PstdioConnectionError(new TypeError("Failed to fetch")), true)}>
        Drop partial response
      </SdkButton>
      <SdkButton onClick={() => fixture.restore()}>Restore response</SdkButton>
      <SdkButton
        onClick={() => {
          fixture.refresh();
          setConnected(true);
        }}
      >
        Reconnect
      </SdkButton>
      <SdkButton onClick={() => fixture.refresh(new Error("This view has an invalid query."))}>Fail view</SdkButton>
      <WorkbenchConnectionProvider connected={connected}>
        <WorkbenchTreeView workbench={fixture.workbench} treeViewId="connection-navigation" />
      </WorkbenchConnectionProvider>
    </div>
  );
};
const meta = {
  title: "UI V1/Product/Workbench/Navigation/Tree/Navigation connection loss",
  description:
    "Connection failures recover silently. Keep loaded content, wait quietly on an initial failure, and restore the response to observe automatic recovery. View errors still offer Retry.",
  component: NavigationConnection,
  decorators: [
    (Story) => (
      <WorkbenchThemeProvider>
        <Story />
      </WorkbenchThemeProvider>
    ),
  ],
} satisfies CanvasMeta<typeof NavigationConnection>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const RetainNavigation: Story = {
  id: "pstdio-workbench-guides-navigation-connection-loss--retain-navigation",
};
export const InitialConnectionFailure: Story = {
  id: "pstdio-workbench-guides-navigation-connection-loss--initial-connection-failure",
  description:
    "The live connection may still be healthy when a page request drops. Never show a connection error banner.",
  args: { initiallyUnavailable: true },
};
export const LocalReadDuringOutage: Story = {
  id: "pstdio-workbench-guides-navigation-connection-loss--local-read-during-outage",
  args: { initiallyConnected: false },
};
export const RetainCompletedNavigation: Story = {
  id: "pstdio-workbench-guides-navigation-connection-loss--retain-completed-navigation",
};
