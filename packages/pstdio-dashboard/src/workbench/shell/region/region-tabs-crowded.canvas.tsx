import { Box } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { PageRef } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { WorkbenchStory } from "../../examples/workbench-story";
import { createWorkbench } from "../../model";

const createCrowdedWorkbench = () => {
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
      icon: "file",
      body: { kind: "react", render: () => <p style={{ padding: "var(--pstdio-space-xl)" }}>{title}</p> },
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
    })),
  });
  workbench.pageLocations.switchProject("crowded-tabs");
  return workbench;
};
const meta = {
  title: "UI V1/Product/Workbench/Panels/Crowded panel tabs",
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
      <div style={{ width: "var(--pstdio-space-lg)" }}>
        <WorkbenchStory {...args} />
      </div>
    </ChakraProvider>
  ),
};
export const ScrollingStaysInPanel: Story = {
  id: "pstdio-workbench-reference-core-api-crowded-panel-tabs--scrolling-stays-in-panel",
  args: { workbench: createCrowdedWorkbench() },
  render: (args) => (
    <ChakraProvider value={psTheme}>
      <div data-testid="outer-viewport" style={{ width: "var(--pstdio-space-md)", overflow: "hidden" }}>
        <div style={{ width: "var(--pstdio-space-lg)" }}>
          <WorkbenchStory {...args} />
        </div>
      </div>
    </ChakraProvider>
  ),
};
export const FullTitle: Story = {
  id: "pstdio-workbench-reference-core-api-crowded-panel-tabs--full-title",
  ...SharedWidth,
  args: { workbench: createCrowdedWorkbench() },
};
