import { expect, test } from "bun:test";
import { EnvironmentProvider } from "@chakra-ui/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { batchWorkbenchChanges } from "../../model/shared/store/workbench-batch";
import { WorkbenchRegion } from "./region";

test("a mounted placement follows its own widget replacement without redrawing for unrelated registrations", async () => {
  const workbench = createWorkbench();
  const renders: string[] = [];
  for (const id of ["first", "second"]) {
    getWorkbenchRenderers(workbench).registerRenderer({
      id,
      render: ({ panel }) => {
        const content = `${id} ${panel.config}`;
        renders.push(content);
        return <output>{content}</output>;
      },
    });
  }
  const widget = { id: "reader", title: "Reader", region: "sidenav", rendererId: "first", config: "original" } as const;
  const { layout } = workbench;
  layout.registerWidget(widget);
  const placement = layout.openWidget(widget.id);
  const replace = (rendererId: string, config: string) =>
    batchWorkbenchChanges(() => {
      layout.unregisterWidget(widget.id, { removePlacements: false, persist: false });
      layout.registerWidget({ ...widget, rendererId, config });
    });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const root = {
    nodeType: 9,
    body: { nodeType: 1, children: [], createNodeMock: () => null },
    getElementById: () => null,
    getRootNode: () => root,
    defaultView: {},
  } as unknown as Document;
  let tree!: ReactTestRenderer;
  try {
    await act(async () => {
      tree = create(
        <EnvironmentProvider value={root}>
          <ChakraProvider value={psTheme}>
            <WorkbenchRegion workbench={workbench} region="sidenav" />
          </ChakraProvider>
        </EnvironmentProvider>,
      );
    });
    const output = () => tree.root.findByType("output").children;
    expect(output()).toEqual(["first original"]);
    await act(async () => {
      layout.registerWidget({ ...widget, id: "unrelated" });
    });
    expect(renders).toEqual(["first original"]);
    await act(async () => replace("second", "updated"));
    expect(layout.getLayout().regions.sidenav.widgets[0]).toBe(placement);
    expect(output()).toEqual(["second updated"]);
    await act(async () => replace("second", "reconfigured"));
    expect(output()).toEqual(["second reconfigured"]);
  } finally {
    await act(async () => tree?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});
