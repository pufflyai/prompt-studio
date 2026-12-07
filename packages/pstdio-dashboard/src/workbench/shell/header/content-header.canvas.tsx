import type { CanvasMeta } from "@pstdio/canvas";
import { Header } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useState } from "react";
import { toActionBarSnapshot } from "../../extension-host/contributions/action-bar-snapshot";
import { createWorkbench, type WorkbenchPanelRenderInput } from "../../model";
import { openOwnedViewMenu } from "../../model/controllers/panel-menus/open-view-menu";
import { WorkbenchActionBar } from "../action-bar/action-bar";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import { Workbench } from "../workbench/workbench";
import { WorkbenchPanelToggles } from "../workbench/workbench-panel-toggles";

const tool = { kind: "page", extensionId: "preview", id: "tool" } as const;
const collection = { kind: "page", extensionId: "preview", id: "collection" } as const;
const Controls = () => {
  const [search, setSearch] = useState("");
  return (
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", width: "100%", justifyContent: "end" }}>
      <SdkButton data-size="xs" data-variant="solid">
        Upgrade all
      </SdkButton>
      <SdkInput
        data-size="xs"
        aria-label="Search extensions"
        placeholder="Search extensions…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
        style={{ width: "calc(var(--ui-spacing) * 48)" }}
      />
    </div>
  );
};
const createHeaderWorkbench = (renderHeader = (_input: WorkbenchPanelRenderInput) => <Controls />) => {
  const workbench = createWorkbench({ defaultPage: tool });
  workbench.modes.registerMode({ id: "project", label: "Project", activate: () => undefined });
  workbench.views.registerView({
    id: "toolbar",
    title: "Controls",
    body: { kind: "react", render: renderHeader },
  });
  workbench.views.registerView({
    id: "extensions",
    title: "Extensions",
    header: { viewId: "toolbar" },
    body: {
      kind: "react",
      render: () => (
        <p style={{ padding: "var(--pstdio-space-xl)" }}>
          Extensions content. Search and Filters follow this live view.
        </p>
      ),
    },
  });
  workbench.views.registerView({
    id: "filters",
    title: "Properties",
    icon: "SlidersHorizontal",
    body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Extension filters</p> },
  });
  workbench.views.registerView({
    id: "notes",
    title: "Notes",
    body: {
      kind: "react",
      render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>Notes has no header controls or view menus.</p>,
    },
  });
  workbench.viewMenus.registerViewMenu({
    id: "filters",
    ownerViewId: "extensions",
    viewId: "filters",
    side: "right",
    hiddenByDefault: false,
  });
  for (const menu of [
    { id: "files", title: "Resources", icon: "Files", side: "right" },
    { id: "activity", title: "Activity", icon: "TextPen", side: "right" },
  ] as const) {
    workbench.views.registerView({
      id: menu.id,
      title: menu.title,
      icon: menu.icon,
      body: {
        kind: "react",
        render: () => (
          <div className="dashboard-stack" style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-lg)" }}>
            <p>{menu.title} content</p>
            <SdkInput data-size="xs" aria-label={`${menu.title} draft`} placeholder="This draft stays with the view" />
          </div>
        ),
      },
    });
    workbench.viewMenus.registerViewMenu({
      id: menu.id,
      ownerViewId: "extensions",
      viewId: menu.id,
      side: menu.side,
      hiddenByDefault: false,
    });
  }
  workbench.pages.registerPage({
    id: "tool",
    ref: tool,
    title: "Extensions",
    path: "tool",
    modeId: "project",
    main: { kind: "view", presentation: "page", cardinality: "one", view: { kind: "view", id: "extensions" } },
    slots: [],
  });
  workbench.pages.registerPage({
    id: "collection",
    ref: collection,
    title: "Tools",
    path: "tools",
    modeId: "project",
    main: { kind: "panels", empty: { kind: "view", id: "notes" } },
    slots: [
      { id: "notes", region: "main", item: { kind: "view", presence: "fixed", view: { kind: "view", id: "notes" } } },
    ],
  });
  workbench.pageLocations.setProject("header-preview");
  workbench.pageLocations.navigate({ kind: "page", page: tool });
  return workbench;
};
export default {
  title: "UI V1/Product/Workbench/Header/Menu header",
  description:
    "Pages put view controls and menus in their page header. Tabs alone have a movable menu header, hidden when empty. Built-in menus start on the right; different edges may stay open together. Narrow menus float at the parent content edge, hugging their content up to the parent height. Drag a tab menu header to dock it and its buttons to reorder.",
  fullscreen: true,
} satisfies CanvasMeta;

export const MovableMenuHeader = () => {
  const [workbench] = useState(createHeaderWorkbench);
  const move = (region: "side" | "secondary") => {
    const content = workbench.pages.getContent();
    if (content) workbench.movePanel(content.widgetId, region);
  };
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)", height: "100%" }}>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
        <SdkButton data-size="xs" onClick={() => workbench.navigation.openTarget({ kind: "page", page: tool })}>
          Show Extensions page
        </SdkButton>
        <SdkButton
          data-size="xs"
          onClick={async () => {
            await workbench.commands.executeCommand("workbench.configureMenuHeader", {
              viewId: "extensions",
              menuSides: { files: "left", filters: "right" },
            });
            const owner = workbench.pages.getContent();
            if (owner) {
              openOwnedViewMenu(workbench, owner.widgetId, "files");
              openOwnedViewMenu(workbench, owner.widgetId, "filters");
            }
          }}
        >
          Open Resources left and Properties right
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => move("side")}>
          Move page to Side
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => move("secondary")}>
          Move page to Bottom
        </SdkButton>
        <SdkButton data-size="xs" onClick={() => workbench.navigation.openTarget({ kind: "page", page: collection })}>
          Show tabbed Main
        </SdkButton>
      </div>
      <div style={{ flex: "1", minHeight: 0, overflow: "hidden" }}>
        <WorkbenchThemeProvider>
          <Workbench
            workbench={workbench}
            panelControlsPlacement="host"
            titleBar={
              <Header>
                <p style={{ flex: "1" }}>Header preview</p>
                <WorkbenchPanelToggles workbench={workbench} />
              </Header>
            }
          />
        </WorkbenchThemeProvider>
      </div>
    </div>
  );
};

export const PageHeaderActions = () => {
  const [workbench] = useState(() => {
    const lifetime = new AbortController().signal;
    return createHeaderWorkbench((render) => (
      <WorkbenchActionBar
        render={render}
        ownerId="preview"
        lifetime={lifetime}
        viewId="toolbar"
        title="Header actions"
        projectId="header-preview"
        extensionId="preview"
        orientation="horizontal"
        load={async () =>
          toActionBarSnapshot(
            {
              items: [
                {
                  id: "open-tools",
                  icon: "ArrowRight",
                  label: "Open Tools",
                  action: { kind: "page", page: collection },
                },
              ],
            },
            "preview",
            "header-preview",
          )
        }
      />
    ));
  });
  return (
    <WorkbenchThemeProvider>
      <Workbench workbench={workbench} panelControlsPlacement="host" />
    </WorkbenchThemeProvider>
  );
};
