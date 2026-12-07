import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { ModeChromeView } from "./mode-chrome";

const Counter = (props: { title: string }) => {
  const { title } = props;
  const [count, setCount] = useState(0);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-xl)" }}>
      <p>{title}</p>
      <SdkButton onClick={() => setCount(count + 1)}>Count: {count}</SdkButton>
    </div>
  );
};
const RetainedModeViews = () => {
  const [example] = useState(() => {
    const workbench = createWorkbench();
    const first = workbench.views.registerView({
      id: "first",
      title: "First view",
      body: { kind: "react", render: () => <Counter title="First view" /> },
    });
    workbench.views.registerView({
      id: "second",
      title: "Second view",
      body: { kind: "react", render: () => <Counter title="Second view" /> },
    });
    return { workbench, first };
  });
  const [viewId, setViewId] = useState<string | undefined>("first");
  return (
    <WorkbenchThemeProvider>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-xl)" }}>
        <p>Increment a counter, switch views or hide them, then return. Each count stays unchanged.</p>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
          <SdkButton onClick={() => setViewId("first")}>First view</SdkButton>
          <SdkButton onClick={() => setViewId("second")}>Second view</SdkButton>
          <SdkButton onClick={() => setViewId(undefined)}>Hide views</SdkButton>
          <SdkButton
            onClick={() => {
              setViewId(undefined);
              example.first.dispose();
            }}
          >
            Remove first view
          </SdkButton>
        </div>
        <div style={{ height: "20rem", background: "var(--pstdio-widget-background)", color: "var(--ui-foreground)" }}>
          <ModeChromeView workbench={example.workbench} viewId={viewId} region="nav" />
        </div>
      </div>
    </WorkbenchThemeProvider>
  );
};
export default {
  title: "UI V1/Product/Workbench/Panels/Mode view retention",
  render: () => <RetainedModeViews />,
} satisfies CanvasMeta;
export const NavigateAndReturn: CanvasFrame = {
  id: "pstdio-workbench-workbench-mode-view-retention--navigate-and-return",
};
