import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { PageRef } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { createHostCapabilityGate } from "pstdio-extensions/bridge/contract";
import { createHostEventPublisher } from "pstdio-extensions/bridge/host";
import { useState } from "react";
import { createWorkbenchWebviewHostCapabilities } from "../../../extension-host/bridge/webview-host-capabilities";
import { createWorkbench } from "../../../model/index";
import { WorkbenchStory } from "../../examples/workbench-story";

const createCrowdedWorkbench = (editors = false) => {
  const page: PageRef = { extensionId: "preview", kind: "page", id: "crowded-tabs" };
  const workbench = createWorkbench({ defaultPage: page, defaultPanelOpenByRegionId: { secondary: true } });
  workbench.modes.registerMode({ id: "crowded", label: "Crowded tabs", activate: () => undefined });
  const labels = [
    "Diff",
    "Preview",
    "a-very-long-resource-name-component.tsx",
    "Terminal",
    "Session notes for review",
    "Docs",
    "Research findings",
    "Design",
  ];
  for (const [index, title] of labels.entries()) {
    workbench.views.registerView({
      id: `tab-${index}`,
      title,
      icon: editors && index === 1 ? undefined : "file",
      body: { kind: "react", render: () => <Text p="md">{title}</Text> },
    });
  }
  workbench.pages.registerPage({
    id: "crowded-tabs",
    ref: page,
    title: "Crowded tabs",
    path: "crowded-tabs",
    modeId: "crowded",
    main: { kind: "view", view: { kind: "view", id: "tab-0" }, cardinality: "one" },
    slots: labels.map((_, index) => ({
      id: `slot-${index}`,
      region: "secondary",
      item: { kind: "view", view: { kind: "view", id: `tab-${index}` }, presence: "open" },
      tab:
        editors && index === 2
          ? { getSnapshot: () => ({ indicator: { icon: "star", label: "Favorite" } }) }
          : undefined,
    })),
  });
  workbench.pageLocations.switchProject("crowded-tabs");
  return workbench;
};
const meta = {
  title: "Product/Workbench/Panels/Crowded panel tabs",
  component: WorkbenchStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const SharedWidth: Story = {
  id: "pstdio-workbench-reference-core-api-crowded-panel-tabs--shared-width",
  args: { workbench: createCrowdedWorkbench() },
  render: (args) => (
    <ChakraProvider value={psTheme}>
      <Box width="3xl">
        <WorkbenchStory {...args} />
      </Box>
    </ChakraProvider>
  ),
};
export const MinimumWidth: Story = {
  id: "pstdio-workbench-reference-core-api-crowded-panel-tabs--minimum-width",
  args: { workbench: createCrowdedWorkbench() },
  render: (args) => (
    <ChakraProvider value={psTheme}>
      <Box width="sm">
        <WorkbenchStory {...args} />
      </Box>
    </ChakraProvider>
  ),
};
export const ScrollingStaysInPanel: Story = {
  id: "pstdio-workbench-reference-core-api-crowded-panel-tabs--scrolling-stays-in-panel",
  args: { workbench: createCrowdedWorkbench() },
  render: (args) => (
    <ChakraProvider value={psTheme}>
      <Box data-testid="outer-viewport" width="xs" overflow="hidden">
        <Box width="sm">
          <WorkbenchStory {...args} />
        </Box>
      </Box>
    </ChakraProvider>
  ),
};
export const FullTitle: Story = {
  id: "pstdio-workbench-reference-core-api-crowded-panel-tabs--full-title",
  ...SharedWidth,
  args: { workbench: createCrowdedWorkbench() },
};

// Exercise the same declared host calls as a webview without writing a real document.
const editorFixture = () => {
  const workbench = createCrowdedWorkbench(true);
  const editors = workbench.layout
    .listPanelInstances("secondary")
    .slice(0, 3)
    .map((placement) => {
      const hostEvents = createHostEventPublisher();
      hostEvents.bind(() => undefined);
      const capabilities = createWorkbenchWebviewHostCapabilities({ workbench, placement, hostEvents });
      const host = createHostCapabilityGate({ capabilities, declaredCapabilities: ["placement.setUnsavedChanges"] });
      return (unsaved: boolean) => host.call({ method: "placement.setUnsavedChanges", params: { unsaved } });
    });
  const report = (unsaved: boolean) => Promise.all(editors.map((editor) => editor(unsaved)));
  const move = () => workbench.movePanel(workbench.layout.listPanelInstances("secondary")[0]!.instanceId, "side");
  return { workbench, report, move };
};

export const UnsavedEditors = () => {
  const [{ workbench, report, move }] = useState(editorFixture);
  return (
    <ChakraProvider value={psTheme}>
      <button type="button" onClick={() => void report(true)}>
        Edit first three
      </button>
      <button type="button" onClick={() => void report(false)}>
        Save edits
      </button>
      <button type="button" onClick={move}>
        Move first to Side
      </button>
      <Box width="full" maxW="sm">
        <WorkbenchStory workbench={workbench} />
      </Box>
    </ChakraProvider>
  );
};
