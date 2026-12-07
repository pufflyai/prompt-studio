import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench } from "../../model";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { Workbench } from "../../shell/workbench/workbench";

const createTabPresentationWorkbench = () => {
  const workbench = createWorkbench();
  const listeners = new Set<() => void>();
  let running = false;
  const toggle = () => {
    running = !running;
    for (const listener of listeners) listener();
  };
  workbench.views.registerView({
    id: "guide.session",
    title: "Session",
    icon: "MessageCircle",
    body: {
      kind: "react",
      render: () => (
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-2xl)" }}>
          <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
            Session tab
          </p>
          <p style={{ color: "var(--ui-muted-foreground)" }}>
            The status indicator replaces the ordinary view icon, so the tab has one leading glyph.
          </p>
        </div>
      ),
    },
  });
  workbench.shellPlacements.registerPlacement({
    id: "guide.session",
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: "guide.session",
      },
    },
    region: "main",
    tab: {
      subscribe: (listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
      getSnapshot: () => ({
        indicator: running
          ? { icon: "LoaderCircle", color: "fg.info", label: "Session status: in_progress" }
          : { icon: "CircleCheck", color: "fg.success", label: "Session status: completed" },
      }),
    },
  });
  return { workbench, toggle };
};
export const TabPresentationExample = () => {
  const [{ workbench, toggle }] = useState(createTabPresentationWorkbench);
  return (
    <WorkbenchThemeProvider>
      <SdkButton onClick={toggle}>Change session status</SdkButton>
      <div
        style={{
          height: "320px",
          minHeight: "240px",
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
