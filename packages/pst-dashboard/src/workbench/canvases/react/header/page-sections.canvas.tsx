import { Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench } from "../../../model/index";
import { WorkbenchStory } from "../../examples/workbench-story";

const page = { kind: "page", extensionId: "preview", id: "cloud" } as const;

const sections = () => {
  const workbench = createWorkbench({ defaultPage: page, initialSidePanelMode: "closed" });
  workbench.modes.registerMode({ id: "project", activate() {}, chrome: { sidenav: "navigation" } });
  for (const [id, title] of [
    ["navigation", "Project navigation"],
    ["machines", "Machines"],
    ["usage", "Usage"],
  ]) {
    workbench.views.registerView({ id, title, body: { kind: "react", render: () => <Text p="md">{title}</Text> } });
  }
  workbench.views.registerView({
    id: "cloud",
    title: "Cloud Control",
    body: {
      kind: "tabs",
      tabs: [
        { id: "machines", title: "Machines", icon: "Server", viewId: "machines" },
        { id: "usage", title: "Usage", icon: "ChartLine", viewId: "usage" },
      ],
    },
  });
  workbench.pages.registerPage({
    id: "cloud",
    ref: page,
    title: "Cloud Control",
    icon: "Cloud",
    path: "cloud",
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "cloud" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  workbench.pageLocations.switchProject("preview");
  workbench.pageLocations.navigate({ kind: "page", page, tab: "usage" });
  return workbench;
};

const meta = {
  title: "Product/Workbench/Header/Page sections",
  component: WorkbenchStory,
  fullscreen: true,
} satisfies CanvasMeta<typeof WorkbenchStory>;
export default meta;
type Story = CanvasFrame<typeof meta>;

export const Sections: Story = {
  id: "pstdio-workbench-header-page-sections--sections",
  args: { workbench: sections() },
};
