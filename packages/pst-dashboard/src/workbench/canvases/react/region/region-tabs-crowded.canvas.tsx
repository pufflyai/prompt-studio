import { Box, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { PageRef } from "@pstdio/sdk/extensions";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import runtimeScript from "pst-extensions/bridge/webview-runtime.bundle.js?raw";
import { renderInlineExtensionRuntimeHtml } from "pst-extensions/bridge/webview-runtime-html";
import { useEffect, useState } from "react";
import { createWorkbench } from "../../../model/index";
import {
  createWorkbenchWebviewHostAdapters,
  createWorkbenchWebviewHostCapabilities,
  getBridgeWebviewHostEventPublisher,
  renderBridgeWebviewFrame,
} from "../../../public/extensions";
import { installResourceChanges } from "../../../shell/resource-changes/change-store";
import { WorkbenchStory } from "../../examples/workbench-story";

const runtimeUrl = URL.createObjectURL(
  new Blob([renderInlineExtensionRuntimeHtml(runtimeScript)], { type: "text/html" }),
);
const editorModule = `export default { mount(root, host) {
  root.innerHTML = '<input aria-label="Draft"><button>Save</button>';
  const report = unsaved => host.call('placement.setUnsavedChanges', {unsaved});
  root.querySelector('input').oninput = () => report(true);
  root.querySelector('button').onclick = () => report(false);
  return () => root.replaceChildren();
} };`;
const moduleUrl = `data:text/javascript;charset=utf-8,${encodeURIComponent(editorModule)}`;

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
      body:
        editors && index < 3
          ? {
              kind: "webview",
              render: ({ instance, visible }) =>
                renderBridgeWebviewFrame({
                  visible,
                  title: `${title} editor`,
                  webview: {
                    runtimeUrl,
                    moduleUrl,
                    capabilities: [index === 0 ? "placement.setUnsavedChanges@1" : "placement.setUnsavedChanges"],
                  },
                  context: {
                    workbench,
                    webviewId: instance.panelId,
                    placement: instance,
                    hostEvents: getBridgeWebviewHostEventPublisher(workbench, instance),
                  },
                  createProps: () => ({}),
                  createHostAdapters: createWorkbenchWebviewHostAdapters,
                }),
            }
          : { kind: "react", render: () => <Text p="md">{title}</Text> },
    });
  }
  for (const [index] of labels.entries())
    workbench.modePlacements.registerPlacement({
      id: `tab-${index}`,
      ref: { kind: "placement", extensionId: "preview", id: `tab-${index}` },
      modeId: "crowded",
      region: "secondary",
      item: { kind: "view", view: { kind: "view", id: `tab-${index}` }, presence: "open" },
      ...(editors && index === 2
        ? { tab: { getSnapshot: () => ({ indicator: { icon: "star", label: "Favorite" } }) } }
        : {}),
    });
  workbench.pages.registerPage({
    id: "crowded-tabs",
    ref: page,
    title: "Crowded tabs",
    path: "crowded-tabs",
    modeId: "crowded",
    view: { kind: "view", id: editors ? "tab-7" : "tab-0" },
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

export const UnsavedEditors = () => {
  const [workbench] = useState(() => createCrowdedWorkbench(true));
  const first = () => workbench.layout.listPanelInstances("secondary")[0]!.instanceId;
  const [activity, setActivity] = useState(false);
  const [finishSave, setFinishSave] = useState<() => Promise<void>>();
  const [result, setResult] = useState("");
  useEffect(() => {
    if (!activity) return;
    const changes = installResourceChanges({
      workbench,
      projectId: "crowded-tabs",
      metadata: { resourceChangeProviders: [{ extensionId: "preview", type: "document", refreshEvents: [] }] },
      resourceChanges: {
        forNavigationItem: async () => false,
        query: async (_, refs) =>
          refs.map((resource) => ({ resource, stamp: { lineage: "document", revision: "2" }, changedSinceSeen: true })),
        read: async () => {
          throw Error("No content provider");
        },
        acknowledge: async () => {
          throw Error("No content provider");
        },
      },
    });
    return () => changes.dispose();
  }, [activity, workbench]);
  const switchDocument = () => {
    const placement = workbench.layout.listPanelInstances("secondary")[0]!;
    const capabilities = createWorkbenchWebviewHostCapabilities({
      workbench,
      placement,
      hostEvents: getBridgeWebviewHostEventPublisher(workbench, placement),
    });
    setFinishSave(() => async () => {
      try {
        await capabilities["placement.setUnsavedChanges"]({ unsaved: false });
        setResult("Old save accepted");
      } catch {
        setResult("Old save rejected");
      }
    });
    workbench.layout.updateWidgetPlacement(first(), {
      resource: { type: "document", id: "next", label: "Next", extensionId: "preview" },
    });
  };
  return (
    <ChakraProvider value={psTheme}>
      <button type="button" onClick={switchDocument}>
        Switch document
      </button>
      <button type="button" onClick={finishSave}>
        Finish old save
      </button>
      <output>{result}</output>
      <button type="button" onClick={() => setActivity(!activity)}>
        Toggle activity
      </button>
      <button type="button" onClick={() => workbench.movePanel(first(), "side")}>
        Move first to Side
      </button>
      <Box width="full" maxW="sm">
        <WorkbenchStory workbench={workbench} />
      </Box>
    </ChakraProvider>
  );
};
