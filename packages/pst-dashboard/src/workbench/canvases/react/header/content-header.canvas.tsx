import { Box, Button, HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { CanvasMeta } from "@pstdio/canvas";
import { Header } from "@pstdio/ui";
import { useState } from "react";
import { toActionBarSnapshot } from "../../../extension-host/contributions/action-bar-snapshot";
import { openOwnedViewMenu } from "../../../model/controllers/panel-menus/open-view-menu";
import { createWorkbench, type WorkbenchPanelRenderInput } from "../../../model/index";
import { Workbench, WorkbenchPanelToggles, WorkbenchThemeProvider } from "../../../public/react";
import { WorkbenchActionBar } from "../../../shell/action-bar/action-bar";
import { frame, variants } from "../../example-frame";
import * as WorkbenchStatusBarExamples from "../workbench/workbench-status-bar.examples";
import * as WorkbenchTitleBarExamples from "../workbench/workbench-title-bar.examples";
import * as HeaderActionsExamples from "./header-actions.examples";
import * as PageSectionsExamples from "./page-sections.examples";
import * as RetainedDocumentPresenceExamples from "./retained-document-presence.examples";
import * as WorkbenchNavChromeExamples from "./workbench-nav-chrome.examples";
import * as WorkbenchPresenceExamples from "./workbench-presence.examples";

const tool = { kind: "page", extensionId: "preview", id: "tool" } as const;
const collection = { kind: "page", extensionId: "preview", id: "collection" } as const;
const Controls = () => {
  const [search, setSearch] = useState("");
  return (
    <HStack w="full" justify="end" gap="sm">
      <Button size="xs" variant="primary">
        Upgrade all
      </Button>
      <Input
        size="xs"
        w="48"
        aria-label="Search extensions"
        placeholder="Search extensions…"
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
    </HStack>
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
      render: () => <Text p="md">Extensions content. Search and Filters follow this live view.</Text>,
    },
  });
  workbench.views.registerView({
    id: "filters",
    title: "Properties",
    icon: "SlidersHorizontal",
    body: { kind: "react", render: () => <Text p="md">Extension filters</Text> },
  });
  workbench.views.registerView({
    id: "notes",
    title: "Notes",
    body: { kind: "react", render: () => <Text p="md">Notes has no header controls or view menus.</Text> },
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
          <Stack p="sm">
            <Text>{menu.title} content</Text>
            <Input size="xs" aria-label={`${menu.title} draft`} placeholder="This draft stays with the view" />
          </Stack>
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
    view: { kind: "view", id: "extensions" },
  });
  workbench.pages.registerPage({
    id: "collection",
    ref: collection,
    title: "Tools",
    path: "tools",
    modeId: "project",
    view: { kind: "view", id: "notes" },
  });
  workbench.pageLocations.setProject("header-preview");
  workbench.pageLocations.navigate({ kind: "page", page: tool });
  return workbench;
};
const meta = {
  description:
    "Pages put view controls and menus in their page header. Tabs have a movable menu header, hidden when empty. Built-in menus start on the right; different edges may stay open together. Narrow menus float at the parent content edge, hugging their content up to the parent height. Drag a tab menu header to dock it and its buttons to reorder.",
  fullscreen: true,
} satisfies CanvasMeta;

const MovableMenuHeaderState = () => {
  const [workbench] = useState(createHeaderWorkbench);
  const move = (region: "side" | "secondary") => {
    const content = workbench.pages.getContent();
    if (content) workbench.movePanel(content.widgetId, region);
  };
  return (
    <Stack h="full" gap="sm">
      <HStack gap="sm" flexWrap="wrap">
        <Button size="xs" onClick={() => workbench.navigation.openTarget({ kind: "page", page: tool })}>
          Show Extensions page
        </Button>
        <Button
          size="xs"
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
        </Button>
        <Button size="xs" onClick={() => move("side")}>
          Move page to Side
        </Button>
        <Button size="xs" onClick={() => move("secondary")}>
          Move page to Bottom
        </Button>
        <Button size="xs" onClick={() => workbench.navigation.openTarget({ kind: "page", page: collection })}>
          Show Tools page
        </Button>
      </HStack>
      <Box flex="1" minH="0" overflow="hidden">
        <WorkbenchThemeProvider>
          <Workbench
            workbench={workbench}
            panelControlsPlacement="host"
            titleBar={
              <Header>
                <Text flex="1">Header preview</Text>
                <WorkbenchPanelToggles workbench={workbench} />
              </Header>
            }
          />
        </WorkbenchThemeProvider>
      </Box>
    </Stack>
  );
};

const PageHeaderActionsState = () => {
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

export default { title: "Product/Workbench/Navigation/Headers and status bar" };

export const MovableMenuHeader = { name: "Movable header", fullscreen: true, ...frame(meta, MovableMenuHeaderState) };

export const PageHeaderActions = {
  name: "Page header actions",
  fullscreen: true,
  ...frame(meta, PageHeaderActionsState),
};

export const FocusedResourceInLibrary = {
  name: "Focused resource",
  fullscreen: true,
  ...variants(HeaderActionsExamples.default, {
    "Focused resource in library": HeaderActionsExamples.FocusedResourceInLibrary,
    "Breadcrumb actions for focused resource": HeaderActionsExamples.BreadcrumbActionsForFocusedResource,
  }),
};

export const Sections = {
  name: "Page sections",
  fullscreen: true,
  ...frame(PageSectionsExamples.default, PageSectionsExamples.Sections),
};

export const CloseAndReopen = {
  name: "Reopen a document",
  fullscreen: true,
  ...frame(RetainedDocumentPresenceExamples.default, RetainedDocumentPresenceExamples.CloseAndReopen),
};

export const SidenavOpen = {
  name: "Browser controls",
  fullscreen: true,
  ...variants(WorkbenchNavChromeExamples.default, {
    "Sidenav open": WorkbenchNavChromeExamples.SidenavOpen,
    "Sidenav closed": WorkbenchNavChromeExamples.SidenavClosed,
  }),
};

export const AcrossOpenTabs = {
  name: "Presence across tabs",
  fullscreen: true,
  ...frame(WorkbenchPresenceExamples.default, WorkbenchPresenceExamples.AcrossOpenTabs),
};

export const HostTitle = {
  name: "Window title",
  fullscreen: true,
  ...variants(WorkbenchTitleBarExamples.default, {
    "Host title": WorkbenchTitleBarExamples.HostTitle,
    "Host panel controls": WorkbenchTitleBarExamples.HostPanelControls,
  }),
};

export const SeveralOwnersInOrder = {
  name: "Status bar",
  fullscreen: true,
  ...variants(WorkbenchStatusBarExamples.default, {
    "Several owners in order": WorkbenchStatusBarExamples.SeveralOwnersInOrder,
    "Mixed item heights": WorkbenchStatusBarExamples.MixedItemHeights,
    "Item registered after mount": WorkbenchStatusBarExamples.ItemRegisteredAfterMount,
    Empty: WorkbenchStatusBarExamples.Empty,
  }),
};

export const ReorderableItems = {
  name: "Reorderable items",
  fullscreen: true,
  ...frame(WorkbenchStatusBarExamples.default, WorkbenchStatusBarExamples.ReorderableItems),
};

export const DetailPopover = {
  name: "Detail popover",
  fullscreen: true,
  ...frame(WorkbenchStatusBarExamples.default, WorkbenchStatusBarExamples.DetailPopover),
};
