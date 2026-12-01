import { expect, test } from "bun:test";
import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import { batchWorkbenchChanges, createWorkbench, type WorkbenchCore } from "@pstdio/workbench";
import { createWorkbenchWebviewHostCapabilities } from "@pstdio/workbench/extensions";
import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { useWebviewViewerGeneration } from "./use-webview-viewer-generation";

interface HarnessProps {
  workbench: WorkbenchCore;
  identity: PlacementIdentity;
  createConnection(): { execute(): Promise<unknown> };
}

function Connection({ createConnection }: Pick<HarnessProps, "createConnection">) {
  const [connection] = useState(createConnection);
  return (
    <button type="button" onClick={connection.execute}>
      Inspect
    </button>
  );
}

function RetainedViewer({ workbench, identity, createConnection }: HarnessProps) {
  const generation = useWebviewViewerGeneration(workbench, identity);
  return generation !== undefined && <Connection key={generation} createConnection={createConnection} />;
}

test("a visible webview reconnects after its placement is closed and reopened in one layout update", async () => {
  const home = { kind: "page", extensionId: "example.viewer", id: "home" } as const;
  const workbench = createWorkbench({ defaultPage: home });
  const panel = { kind: "placement", extensionId: "example.viewer", id: "reader" } as const;
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.pages.registerPage({
    id: "home",
    ref: home,
    title: "Home",
    path: "home",
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  workbench.pageLocations.setProject("project");
  expect(workbench.pageLocations.navigate({ kind: "page", page: home }).ok).toBe(true);
  workbench.views.registerView({ id: "reader", title: "Reader", body: { kind: "react", render: () => null } });
  workbench.modePlacements.registerPlacement({
    id: "reader",
    ref: panel,
    modeId: "project",
    region: "side",
    item: { kind: "view", view: { kind: "view", id: "reader" }, presence: "closed" },
  });
  const identity = workbench.modePlacements.openPlacement({ panel });
  let calls = 0;
  workbench.commands.registerCommand({ id: "inspect", label: "Inspect" }, { execute: () => ++calls });

  const createConnection = () => {
    const capabilities = createWorkbenchWebviewHostCapabilities({
      workbench,
      placement: workbench.layout.getActivePanel("side")!,
      extensionId: panel.extensionId,
      projectId: "project",
    });
    return { execute: async () => capabilities["commands.execute"]({ commandId: "inspect" }) };
  };
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(
        <RetainedViewer workbench={workbench} identity={identity} createConnection={createConnection} />,
      );
    });
    const run = () => renderer!.root.findByType("button").props.onClick as () => Promise<unknown>;
    const runOldFrame = run();
    await runOldFrame();
    await act(async () => {
      batchWorkbenchChanges(() => {
        workbench.closePlacement(identity);
        expect(workbench.modePlacements.openPlacement({ panel })).toEqual(identity);
      });
    });
    await expect(runOldFrame()).rejects.toThrow("The calling viewer is no longer open");
    await run()();
    expect(calls).toBe(2);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
