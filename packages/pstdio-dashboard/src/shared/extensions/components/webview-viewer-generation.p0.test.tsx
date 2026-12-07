import { expect, spyOn, test } from "bun:test";
import type { PlacementIdentity } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbenchWebviewHostCapabilities } from "../../../workbench/extension-host/bridge/webview-host-capabilities";
import { batchWorkbenchChanges, createWorkbench, type WorkbenchCore } from "../../../workbench/model";
import { useWebviewConnection } from "./use-webview-connection";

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
  const { key } = useWebviewConnection(workbench, identity);
  return <Connection key={key} createConnection={createConnection} />;
}

test("a webview renews its connection and preserves its mounted state on a separate close and reopen", async () => {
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

    const retainedFrame = run();
    await act(async () => {
      await workbench.closePlacement(identity);
    });
    await expect(retainedFrame()).rejects.toThrow("The calling viewer is no longer open");
    await act(async () => {
      expect(workbench.modePlacements.openPlacement({ panel })).toEqual(identity);
    });
    expect(run()).toBe(retainedFrame);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("navigating away from a retained page keeps its connected frame mounted", async () => {
  const page = { kind: "page", extensionId: "example.viewer", id: "reader" } as const;
  const away = { ...page, id: "away" };
  const workbench = createWorkbench({ defaultPage: page });
  workbench.modes.registerMode({ id: "project", activate() {} });
  workbench.views.registerView({ id: "reader", title: "Reader", body: { kind: "react", render: () => null } });
  workbench.pages.registerPage({
    id: page.id,
    ref: page,
    title: "Reader",
    path: page.id,
    modeId: "project",
    main: { kind: "view", view: { kind: "view", id: "reader" }, cardinality: "one", presentation: "page" },
    slots: [],
  });
  workbench.pages.registerPage({
    id: away.id,
    ref: away,
    title: "Away",
    path: away.id,
    modeId: "project",
    main: { kind: "panels" },
    slots: [],
  });
  workbench.pageLocations.setProject("project");
  expect(workbench.pageLocations.navigate({ kind: "page", page }).ok).toBe(true);
  const identity = workbench.pages.getContent()!.placementIdentity!;
  let connections = 0;
  const createConnection = () => {
    connections++;
    return { execute: async () => {} };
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
    await act(async () => {
      expect(workbench.pageLocations.navigate({ kind: "page", page: away }).ok).toBe(true);
    });
    expect(workbench.viewers.getOpenGeneration(identity)).toBeUndefined();
    expect(renderer!.root.findByType("button")).toBeDefined();
    await act(async () => {
      expect(workbench.pageLocations.navigate({ kind: "page", page }).ok).toBe(true);
    });
    expect(connections).toBe(1);
    await act(async () => {
      expect(workbench.pageLocations.navigate({ kind: "page", page: away }).ok).toBe(true);
      expect(workbench.pageLocations.navigate({ kind: "page", page }).ok).toBe(true);
    });
    expect(connections).toBe(1);
  } finally {
    await act(async () => renderer?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("transferring a live viewer to a new placement keeps its frame and guest state", async () => {
  const workbench = createWorkbench();
  const side = { kind: "mode", modeId: "project", placementId: "reader", instanceKey: "file" } as const;
  const main = { kind: "page", pageId: "home", slotId: "main", instanceKey: "file" } as const;
  const generation = spyOn(workbench.viewers, "getOpenGeneration").mockImplementation((identity) =>
    identity.kind === "mode" ? 1 : 2,
  );
  const connect = () => ({ execute: async () => {} });
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const viewer = (identity: PlacementIdentity) => (
    <RetainedViewer workbench={workbench} identity={identity} createConnection={connect} />
  );
  let renderer: ReactTestRenderer | undefined;
  try {
    await act(async () => {
      renderer = create(viewer(side));
    });
    const guest = renderer!.root.findByType("button").props.onClick;
    await act(async () => {
      renderer!.update(viewer(main));
    });
    expect(renderer!.root.findByType("button").props.onClick).toBe(guest);
  } finally {
    await act(async () => renderer?.unmount());
    generation.mockRestore();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
    await workbench.dispose();
  }
});
