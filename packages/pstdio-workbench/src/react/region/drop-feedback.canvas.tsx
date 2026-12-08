import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench } from "pstdio-dashboard/workbench-source/model/index.ts";
import { WorkbenchStory } from "../../examples/workbench-story";

const createDropFeedbackWorkbench = (pinned = false, floating = false) => {
  const page = { kind: "page", extensionId: "preview", id: "drop-feedback" } as const;
  const workbench = createWorkbench({
    defaultPage: page,
    initialSidePanelMode: floating ? "floating" : "attached",
    defaultPanelOpenByRegionId: { side: true, secondary: true },
  });
  workbench.modes.registerMode({ id: "drop-feedback", label: "Drop feedback", activate() {} });
  workbench.views.registerView({
    id: "document",
    title: "Document",
    body: {
      kind: "react",
      render: (input) => (
        <Box p="md">
          <Text>{input.instance.resource?.label ?? "Open related resources"}</Text>
        </Box>
      ),
    },
  });
  workbench.pages.registerPage({
    id: page.id,
    ref: page,
    modeId: "drop-feedback",
    path: "drop-feedback",
    main: { kind: "view", view: { kind: "view", id: "document" }, cardinality: "one" },
    slots: [],
  });
  workbench.pageLocations.switchProject("drop-feedback");
  for (const region of ["side", "secondary"] as const) {
    workbench.shellPlacements.registerPlacement({
      id: region,
      region,
      item: {
        kind: "binding",
        binding: {
          kinds: [{ kind: "resource-kind", id: "document" }],
          view: { kind: "view", id: "document" },
          cardinality: "many",
        },
      },
    });
  }
  for (const [id, label, placementId, open] of [
    ["notes", "Implementation notes", "side", "pin"],
    ["latest", "Latest session", "side", "preview"],
    ["incoming", "Incoming session", "secondary", pinned ? "pin" : "preview"],
  ] as const) {
    workbench.shellPlacements.openPlacement({
      placementId,
      resource: { type: "document", id, label, projectId: "drop-feedback", extensionId: "preview" },
      open,
    });
  }
  return workbench;
};
const meta = {
  title: "Product/Workbench/Panels/Drop feedback",
  component: WorkbenchStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;
export const PreviewInsertion: Story = {
  id: "pstdio-workbench-reference-core-api-drop-feedback--preview-insertion",
  args: { workbench: createDropFeedbackWorkbench() },
};
export const DarkPreviewInsertion: Story = {
  id: "pstdio-workbench-reference-core-api-drop-feedback--dark-preview-insertion",
  args: { workbench: createDropFeedbackWorkbench(), initialThemePreference: "pstdio-dark" },
};
export const PinnedInsertion: Story = {
  id: "pstdio-workbench-reference-core-api-drop-feedback--pinned-insertion",
  args: { workbench: createDropFeedbackWorkbench(true) },
};
export const FloatingInsertion: Story = {
  id: "pstdio-workbench-reference-core-api-drop-feedback--floating-insertion",
  args: { workbench: createDropFeedbackWorkbench(false, true) },
};
