import { ProgressButton } from "@pstdio/ui";
import { createWorkbench } from "pstdio-dashboard/testing";
import { Workbench, WorkbenchThemeProvider } from "pstdio-dashboard/testing/react";
import { useEffect, useState } from "react";

// Use public package exports so this exercises React Compiler's production output.

const page = (id: string) => ({ kind: "page" as const, extensionId: "preview", id });

export const PageReturn = () => {
  const [workbench] = useState(() => {
    const w = createWorkbench({ initialSidePanelMode: "closed" });
    w.modes.registerMode({ id: "project", chrome: { sidenav: "navigation" }, activate() {} });
    w.views.registerView({
      id: "navigation",
      title: "Navigation",
      body: {
        kind: "react",
        render: () => (
          <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-md)" }}>
            <ProgressButton onClick={() => w.navigation.openTarget({ kind: "page", page: page("home") })}>
              Home
            </ProgressButton>
            <ProgressButton
              onClick={() =>
                w.navigation.openTarget({
                  kind: "page",
                  page: page("canvas"),
                  resource: { type: "canvas", id: "design", label: "Design" },
                  open: "preview",
                })
              }
            >
              Canvas
            </ProgressButton>
          </div>
        ),
      },
    });
    w.views.registerView({
      id: "home",
      title: "Home",
      body: {
        kind: "react",
        render: () => (
          <div className="pstdio-stack" style={{ padding: "var(--pstdio-space-md)" }}>
            <p>Home content</p>
            <input aria-label="Home draft" />
          </div>
        ),
      },
    });
    w.views.registerView({
      id: "canvas",
      title: "Canvas",
      body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-md)" }}>Canvas content</p> },
    });
    const canvasTabs = { kind: "placement" as const, extensionId: "preview", id: "canvas-tabs" };
    w.modePlacements.registerPlacement({
      id: "canvas-tabs",
      ref: canvasTabs,
      modeId: "project",
      region: "main",
      mountStrategy: "keep-mounted",
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", id: "canvas" }],
          view: { kind: "view", id: "canvas" },
          cardinality: "many",
        },
      },
    });
    w.pages.registerPage({
      id: "home",
      ref: page("home"),
      path: "home",
      modeId: "project",
      main: { kind: "view", view: { kind: "view", id: "home" }, cardinality: "one", presentation: "page" },
      slots: [],
    });
    w.pages.registerPage({
      id: "canvas",
      ref: page("canvas"),
      path: "canvas",
      modeId: "project",
      resource: { kinds: [{ kind: "resource-kind", id: "canvas" }] },
      main: { kind: "panels", landing: canvasTabs },
      slots: [],
    });
    w.pageLocations.setProject("page-return");
    w.navigation.openTarget({ kind: "page", page: page("home") });
    return w;
  });
  useEffect(
    () => () => {
      void workbench.dispose();
    },
    [workbench],
  );
  return (
    <WorkbenchThemeProvider>
      <div style={{ height: "100dvh" }}>
        <Workbench workbench={workbench} />
      </div>
    </WorkbenchThemeProvider>
  );
};

export default { title: "UI V1/Product/Workbench/Panels/Page return", fullscreen: true };
