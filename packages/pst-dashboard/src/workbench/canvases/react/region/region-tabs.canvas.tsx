import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { PageRef } from "@pstdio/sdk/extensions";
import { createWorkbench, workbenchPanelRegions, workbenchRegionTabLeadingMenuPath } from "../../../model/index";
import { WorkbenchStory } from "../../examples/workbench-story";

const registerPanels = (
  workbench: ReturnType<typeof createWorkbench>,
  options: { multiple?: boolean; closable?: boolean },
) => {
  for (const region of ["secondary", "side"] as const) {
    for (const suffix of options.multiple ? ["first", "second"] : ["first"]) {
      const id = `${region}.${suffix}`;
      workbench.modePlacements.registerPlacement({
        id,
        ref: { kind: "placement", extensionId: "preview", id },
        modeId: "panel-tabs",
        region,
        item: {
          kind: "view",
          view: { kind: "view", id },
          presence: options.closable || suffix === "second" ? "open" : "fixed",
        },
      });
    }
  }
};
const createPanelWorkbench = (
  options: {
    alwaysShowTabs?: boolean;
    multiple?: boolean;
    actions?: boolean;
    closable?: boolean;
    resource?: boolean;
    menu?: boolean;
    menusOnly?: boolean;
  } = {},
) => {
  const page: PageRef = { extensionId: "preview", kind: "page", id: "panel-tabs" };
  const workbench = createWorkbench({
    defaultPage: page,
    initialSidePanelMode: "attached",
    defaultPanelOpenByRegionId: { secondary: true },
    regionSettings: Object.fromEntries(
      workbenchPanelRegions.map((region) => [region, { alwaysShowTabs: options.alwaysShowTabs }]),
    ),
  });
  workbench.modes.registerMode({ id: "panel-tabs", label: "Panel tabs", activate: () => undefined });
  for (const region of workbenchPanelRegions) {
    for (const suffix of ["first", "second"]) {
      const id = `${region}.${suffix}`;
      workbench.views.registerView({
        id,
        title: `${region} ${suffix}`,
        body: {
          kind: "react",
          render: () => (
            <Box p="md">
              <Text>{id} content</Text>
            </Box>
          ),
        },
      });
    }
    if (options.actions) {
      const id = `${region}.refresh`;
      workbench.commands.registerCommand(
        { id, label: `Refresh ${region}`, icon: "refresh-cw" },
        { execute: () => undefined },
      );
      workbench.layout.registerMenuItem(workbenchRegionTabLeadingMenuPath(region), { commandId: id });
    }
  }
  if (options.menu) {
    workbench.viewMenus.registerViewMenu({
      id: "inspector",
      ownerViewId: "main.first",
      viewId: "main.second",
      side: "right",
    });
  }
  if (!options.menusOnly) registerPanels(workbench, options);
  workbench.pages.registerPage({
    id: "panel-tabs",
    ref: page,
    title: "Panel tabs",
    path: "panel-tabs",
    modeId: "panel-tabs",
    view: { kind: "view", id: "main.first" },
  });
  const resourcePage = { ...page, id: "document" };
  workbench.pages.registerPage({
    id: "document",
    ref: resourcePage,
    title: "Document",
    path: "document",
    modeId: "panel-tabs",
    parentId: "panel-tabs",
    resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
    view: { kind: "view", id: "main.first" },
  });
  workbench.pageLocations.switchProject("preview-panel-tabs");
  if (options.menusOnly) {
    for (const region of ["secondary", "side"] as const) {
      const id = `${region}.menu`;
      workbench.layout.registerPanelMenu({
        id,
        title: `${region} menu`,
        region: `${region}-right-menu`,
        rendererId: `${region}.second`,
        regionCollapsible: false,
      });
      workbench.layout.openWidget(id);
    }
  }
  if (options.resource) {
    workbench.pageLocations.navigate({
      kind: "page",
      page: resourcePage,
      resource: { type: "document", id: "one", label: "Design notes" },
    });
  }
  return workbench;
};
const createUnavailableMenuWorkbench = () => {
  const workbench = createPanelWorkbench();
  workbench.modes.registerMode({ id: "main-only", label: "Main only", panels: ["main"], activate: () => undefined });
  workbench.layout.registerPlaceholder({
    id: "unavailable-menu",
    title: "Unavailable menu",
    region: "side-right-menu",
    rendererId: "side.second",
    regionCollapsible: false,
  });
  workbench.modes.setActiveMode("main-only");
  return workbench;
};
const meta = {
  title: "Product/Workbench/Panels/Panel tabs",
  component: WorkbenchStory,
  description:
    "Pages have no tab. Side and Bottom keep their last tab and Close button. alwaysShowTabs overrides the single-tab default. Header actions remain available without tabs.",
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SingleItems: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-items",
  args: { workbench: createPanelWorkbench() },
};
export const MenuOnlyPanels: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--menu-only-panels",
  args: { workbench: createPanelWorkbench({ menusOnly: true }) },
};
export const UnavailableMenuPanel: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--unavailable-menu-panel",
  args: { workbench: createUnavailableMenuWorkbench() },
};
export const AlwaysShowTabs: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--always-show-tabs",
  args: { workbench: createPanelWorkbench({ alwaysShowTabs: true }) },
};
export const SingleResourcePage: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-resource-page",
  args: { workbench: createPanelWorkbench({ resource: true }) },
};
export const SingleResourceWithMenu: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-resource-with-menu",
  args: { workbench: createPanelWorkbench({ resource: true, menu: true }) },
};
export const SingleClosablePanel: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-closable-panel",
  args: { workbench: createPanelWorkbench({ closable: true }) },
};
export const HiddenSingleTabs: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--hidden-single-tabs",
  args: { workbench: createPanelWorkbench({ closable: true, alwaysShowTabs: false }) },
};
export const AlwaysShowClosablePanel: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--always-show-closable-panel",
  args: { workbench: createPanelWorkbench({ closable: true, alwaysShowTabs: true }) },
};
export const MultipleItems: Story = {
  description: "Close a Side tab, then open the remaining tab’s context menu to reopen it.",
  id: "pstdio-workbench-reference-core-api-panel-tabs--multiple-items",
  args: { workbench: createPanelWorkbench({ multiple: true, closable: true }) },
};
export const ActionsWithoutTabs: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--actions-without-tabs",
  args: { workbench: createPanelWorkbench({ actions: true }) },
};
