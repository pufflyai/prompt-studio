import { Input, Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { useState } from "react";
import { createWorkbench } from "../../../model/index";
import { WorkbenchStory } from "../workbench-story";

interface SidePanelStoryProps {
  detachable?: boolean;
  empty?: boolean;
}
const SidePanelStory = (props: SidePanelStoryProps) => {
  const { detachable, empty } = props;
  const [workbench] = useState(() => {
    const instance = createWorkbench({
      floatingPanels: detachable === false ? "hidden" : "visible",
      initialSidePanelMode: "closed",
    });
    instance.views.registerView({
      id: "side-panel.canvas",
      title: "Canvas",
      body: {
        kind: "react",
        render: () => <Text p="md">Open the Side Panel to edit the object name.</Text>,
      },
    });
    instance.views.registerView({
      id: "side-panel.inspector",
      title: "Inspector",
      body: {
        kind: "react",
        render: () => (
          <Stack p="md" gap="sm">
            <Text>Object name</Text>
            <Input aria-label="Object name" defaultValue="Clay Study" />
          </Stack>
        ),
      },
    });
    instance.shellPlacements.registerPlacement({
      id: "side-panel.canvas",
      item: {
        kind: "view",
        presence: "fixed",
        view: {
          kind: "view",
          id: "side-panel.canvas",
        },
      },
      region: "main",
    });
    if (!empty)
      instance.shellPlacements.registerPlacement({
        id: "side-panel.inspector",
        item: {
          kind: "view",
          presence: "fixed",
          view: {
            kind: "view",
            id: "side-panel.inspector",
          },
        },
        region: "side",
      });
    return instance;
  });
  return <WorkbenchStory workbench={workbench} />;
};
const meta = {
  title: "Product/Reference/Core API/Side panel",
  fullscreen: true,
} satisfies CanvasMeta;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const AttachedOnly: Story = {
  id: "pstdio-workbench-reference-core-api-side-panel--attached-only",
  description: "An attached-only panel opens from the navigation bar and cannot float.",
  render: () => <SidePanelStory detachable={false} />,
};
export const Floating: Story = {
  id: "pstdio-workbench-reference-core-api-side-panel--floating",
  description:
    "Open the Side Panel from the navigation bar, then float it. Dragging a docked panel moves it with the pointer and rearranges the layout at the destination edge. Floating-panel snap markers sit at the bottom left, center and right, with matching 12px insets from the window bottom and sides, even with a status bar. The floating header context menu and Appearance settings choose Snap to alignment or Move freely. Muted corner strokes appear only on close hover, keyboard focus or active resizing. Size and free position survive close and reload. Alt+Shift+Left/Right changes alignment.",
  render: () => <SidePanelStory />,
};

export const EmptyShell: Story = {
  id: "pstdio-workbench-reference-core-api-side-panel--empty-shell",
  description: "The generic Side Panel can open and attach before any provider places content in it.",
  render: () => <SidePanelStory empty />,
};
