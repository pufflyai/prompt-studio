import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { PageRef } from "@pstdio/sdk/extensions";
import { createWorkbench, workbenchPanelRegions, workbenchRegionTabLeadingMenuPath } from "../../../model/index";
import { frame, variants } from "../../example-frame";
import { WorkbenchStory } from "../../examples/workbench-story";
import * as RegionTabActionsExamples from "./region-tab-actions.examples";
import * as RegionTabsCrowdedExamples from "./region-tabs-crowded.examples";
import * as StaticTabActionsExamples from "./static-tab-actions.examples";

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
  component: WorkbenchStory,
  description:
    "Pages have no tab. Side and Bottom keep their last tab and Close button. alwaysShowTabs overrides the single-tab default. Header actions remain available without tabs.",
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;

type Story = CanvasFrame<typeof meta>;
const SingleItemsState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-items",
  args: { workbench: createPanelWorkbench() },
};
const MenuOnlyPanels: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--menu-only-panels",
  args: { workbench: createPanelWorkbench({ menusOnly: true }) },
};
const UnavailableMenuPanel: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--unavailable-menu-panel",
  args: { workbench: createUnavailableMenuWorkbench() },
};
const AlwaysShowTabs: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--always-show-tabs",
  args: { workbench: createPanelWorkbench({ alwaysShowTabs: true }) },
};
const SingleResourcePage: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-resource-page",
  args: { workbench: createPanelWorkbench({ resource: true }) },
};
const SingleResourceWithMenu: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-resource-with-menu",
  args: { workbench: createPanelWorkbench({ resource: true, menu: true }) },
};
const SingleClosablePanelState: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--single-closable-panel",
  args: { workbench: createPanelWorkbench({ closable: true }) },
};
const HiddenSingleTabs: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--hidden-single-tabs",
  args: { workbench: createPanelWorkbench({ closable: true, alwaysShowTabs: false }) },
};
const AlwaysShowClosablePanel: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--always-show-closable-panel",
  args: { workbench: createPanelWorkbench({ closable: true, alwaysShowTabs: true }) },
};
const MultipleItemsState: Story = {
  description: "Close a Side tab, then open the remaining tab’s context menu to reopen it.",
  id: "pstdio-workbench-reference-core-api-panel-tabs--multiple-items",
  args: { workbench: createPanelWorkbench({ multiple: true, closable: true }) },
};
const ActionsWithoutTabs: Story = {
  id: "pstdio-workbench-reference-core-api-panel-tabs--actions-without-tabs",
  args: { workbench: createPanelWorkbench({ actions: true }) },
};

export default { title: "Product/Workbench/Panels/Tabs" };

export const SingleItems = {
  name: "Tab visibility",
  fullscreen: true,
  ...variants(meta, {
    "Single items": SingleItemsState,
    "Menu only panels": MenuOnlyPanels,
    "Unavailable menu panel": UnavailableMenuPanel,
    "Always show tabs": AlwaysShowTabs,
    "Single resource page": SingleResourcePage,
    "Single resource with menu": SingleResourceWithMenu,
  }),
};

export const SingleClosablePanel = {
  name: "Closing tabs",
  fullscreen: true,
  ...variants(meta, {
    "Single closable panel": SingleClosablePanelState,
    "Hidden single tabs": HiddenSingleTabs,
    "Always show closable panel": AlwaysShowClosablePanel,
    "Actions without tabs": ActionsWithoutTabs,
  }),
};

export const MultipleItems = { name: "Multiple items", fullscreen: true, ...frame(meta, MultipleItemsState) };

export const EditableTitleAndBoundResource = {
  name: "Edit tab title",
  ...frame(RegionTabActionsExamples.default, RegionTabActionsExamples.EditableTitleAndBoundResource),
};

export const SharedWidth = {
  name: "Crowded tabs",
  fullscreen: true,
  ...variants(RegionTabsCrowdedExamples.default, {
    "Shared width": RegionTabsCrowdedExamples.SharedWidth,
    "Minimum width": RegionTabsCrowdedExamples.MinimumWidth,
    "Scrolling stays in panel": RegionTabsCrowdedExamples.ScrollingStaysInPanel,
    "Full title": RegionTabsCrowdedExamples.FullTitle,
  }),
};

export const UnsavedEditors = {
  name: "Unsaved editors",
  fullscreen: true,
  ...frame(RegionTabsCrowdedExamples.default, RegionTabsCrowdedExamples.UnsavedEditors),
};

export const PinAndUnpin = {
  name: "Static tab actions",
  ...variants(StaticTabActionsExamples.default, {
    "Pin and unpin": StaticTabActionsExamples.PinAndUnpin,
    "Add after pin": StaticTabActionsExamples.AddAfterPin,
    "Desktop tab window action": StaticTabActionsExamples.Desktop,
    "Desktop standalone tab window": StaticTabActionsExamples.Standalone,
  }),
};
