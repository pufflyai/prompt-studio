import { expect, test } from "bun:test";
import { modePanelFixture, pageRef } from "../../model/controllers/page-runtime/mode-panel-state.fixture";
import {
  createResourceViewerFixture,
  viewerPage,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { retainRecentViewPlacements } from "../../shell/region/retained-view-lifetime";
import { executeWorkbenchExtensionCommandResponse } from "../host/workbench-extension-command";
import { getBridgeWebviewHostEventPublisher } from "./bridge-webview-renderer";
import { withFrameSignal } from "./webview-command-streams";
import { createWorkbenchWebviewHostAdapters } from "./webview-host-capabilities";

test("a pinned webview defers new writes while its page is away", async () => {
  const { w, openMain, other } = createResourceViewerFixture({ tabs: true });
  const cancellation = new AbortController();
  try {
    await openMain("pinned");
    const placement = w.layout.getActivePanel("main")!;
    const hostEvents = getBridgeWebviewHostEventPublisher(w, placement);
    hostEvents.bind(() => {});
    const write = "example.readers.command.write";
    const read = "example.readers.command.read";
    const calls: string[] = [];
    const adapters = createWorkbenchWebviewHostAdapters({
      workbench: w,
      placement,
      projectId: "project",
      hostEvents,
      isBackgroundRead: (commandId) => commandId === read,
      async executeCommand(request) {
        calls.push(request.commandId);
      },
    });
    other();
    expect(w.viewers.captureContext(placement.placementIdentity).isViewerCurrent?.()).toBe(true);
    const pending = adapters.executeCommand({ commandId: write }, cancellation.signal);
    void pending.catch(() => {});
    await adapters.executeCommand({ commandId: read }, cancellation.signal);
    expect(calls).toEqual([read]);

    await openMain("pinned");
    await pending;
    expect(calls).toEqual([read, write]);

    await openMain("another-tab");
    expect(w.viewers.isViewerPresented(placement.placementIdentity!)).toBe(false);
    await adapters.executeCommand({ commandId: write }, cancellation.signal);
    expect(calls).toEqual([read, write, write]);
  } finally {
    cancellation.abort();
    await w.dispose();
  }
});

test.each([
  "another tab",
  "a hidden companion",
])("a deferred write preserves the view after selecting %s", async (destination) => {
  const { w, openMain, other } = createResourceViewerFixture({ tabs: true });
  const cancellation = new AbortController();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let visible = { value: false };
  let started = false;
  const listeners = new Set<() => void>();
  const setVisible = (value: boolean) => {
    visible = { value };
    for (const listener of listeners) listener();
  };
  try {
    await openMain("pinned");
    const placement = w.layout.getActivePanel("main")!;
    const response = {
      outcome: { status: "success", value: "saved", navigationRequests: [{ kind: "page", page: viewerPage("home") }] },
    };
    const adapters = createWorkbenchWebviewHostAdapters({
      workbench: w,
      placement,
      projectId: "project",
      isBackgroundRead: () => false,
      frameVisibility: {
        isVisible: () => visible.value,
        capture() {
          const captured = visible;
          return () => captured.value && captured === visible;
        },
        subscribe(listener) {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
      },
      executeCommand: (request, signal, invocation) =>
        executeWorkbenchExtensionCommandResponse(
          {
            workbench: w,
            projectId: "project",
            async executeCommand() {
              started = true;
              entered.resolve();
              await release.promise;
              return response;
            },
          },
          request.commandId,
          { placement: placement.placementIdentity, signal, isViewerCurrent: invocation?.isViewerCurrent },
        ),
    });
    other();
    const pending = adapters.executeCommand({ commandId: "example.readers.command.write" }, cancellation.signal);
    void pending.catch(() => {});
    await openMain("pinned");
    await Promise.resolve();
    expect(started).toBe(false);
    setVisible(true);
    await entered.promise;
    if (destination === "another tab") await openMain("another-tab");
    else {
      setVisible(false);
      setVisible(true);
    }
    const selected = w.pages.store.getState().location;
    release.resolve();
    expect(await pending).toBe(response);
    expect(w.pages.store.getState().location).toBe(selected);
  } finally {
    release.resolve();
    cancellation.abort();
    await w.dispose();
  }
});

test("disposing a workbench rejects a command still waiting for its viewer", async () => {
  const { w, openMain, other } = createResourceViewerFixture({ tabs: true });
  const cancellation = new AbortController();
  try {
    await openMain("pinned");
    const adapters = createWorkbenchWebviewHostAdapters({
      workbench: w,
      placement: w.layout.getActivePanel("main")!,
      projectId: "project",
      isBackgroundRead: () => false,
      async executeCommand() {
        return "saved";
      },
    });
    other();
    const pending = adapters
      .executeCommand({ commandId: "example.readers.command.write" }, cancellation.signal)
      .catch((error: Error) => error.message);
    await w.dispose();
    const result = await Promise.race([pending, new Promise((resolve) => setImmediate(() => resolve("waiting")))]);
    expect(result).toBe("The calling viewer is no longer open");
  } finally {
    cancellation.abort();
    await w.dispose();
  }
});

test("leaving a loading preview releases its cancelled view before returning", async () => {
  const { w, open, navigate } = modePanelFixture();
  open("loading-canvas", "main");
  const instance = w.layout.listPanelInstances("main").find((p) => p.resource?.id === "loading-canvas")!;
  const events = getBridgeWebviewHostEventPublisher(w, instance);
  events.bind(() => {});
  const loaded = Promise.withResolvers<void>();
  let signal!: AbortSignal;
  const pending = withFrameSignal(events, async (current) => {
    signal = current;
    await loaded.promise;
    current.throwIfAborted();
    return "ready";
  });
  const initial = {
    placements: [w.layout.getLayout().regions.main.widgets.find((p) => p.widgetId === instance.instanceId)!],
    expires: new Map<string, number>(),
  };
  navigate("alpha-list");
  loaded.resolve();
  try {
    expect(signal.aborted).toBe(true);
    const retained = retainRecentViewPlacements(initial, [], new Set(["document"]), new Set(), 0);
    expect(retained.placements).toEqual([]);
    open("loading-canvas", "main");
    const reopened = w.layout.listPanelInstances("main").find((p) => p.resource?.id === "loading-canvas")!;
    const nextEvents = getBridgeWebviewHostEventPublisher(w, reopened);
    expect(
      await withFrameSignal(nextEvents, async (current) => {
        current.throwIfAborted();
        return "ready";
      }),
    ).toBe("ready");
  } finally {
    await pending.catch(() => {});
    await w.dispose();
  }
});

test("a retained static tab keeps the same read authority while its resource page is hidden", async () => {
  const { w, navigate } = modePanelFixture(new Map(), true, [
    {
      id: "reader",
      ref: pageRef("reader"),
      path: "reader",
      modeId: "alpha",
      parentId: "alpha",
      resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
      main: { kind: "panels", landing: "summary" },
      slots: [
        {
          id: "summary",
          region: "main",
          item: { kind: "view", view: { kind: "view", id: "document" }, presence: "open" },
        },
      ],
    },
  ]);
  try {
    expect(navigate("reader", "a").ok).toBe(true);
    const placement = w.layout.getActivePanel("main")!;
    expect(placement.resource?.id).toBe("a");
    const read = w.viewers.captureDataContext(placement.placementIdentity);
    expect(read.isViewerCurrent?.()).toBe(true);

    expect(navigate("alpha").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(true);
    const whileHidden = w.viewers.captureDataContext(placement.placementIdentity);
    expect(whileHidden.isViewerCurrent?.()).toBe(true);
    expect(navigate("reader", "a").ok).toBe(true);
    expect(whileHidden.isViewerCurrent?.()).toBe(true);

    expect(navigate("alpha").ok).toBe(true);
    w.resources.removed(placement.resource!);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(false);
    expect(navigate("reader", "a").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(true);
  } finally {
    await w.dispose();
  }
});

test("a mode placement keeps its read lifetime while its Main landing is cached", async () => {
  const panel = { kind: "placement" as const, extensionId: "test", id: "mode-landing" };
  const { w, navigate } = modePanelFixture();
  w.modePlacements.registerPlacement({
    id: "mode-landing",
    ref: panel,
    modeId: "alpha",
    region: "main",
    item: { kind: "view", view: { kind: "view", id: "document" }, presence: "closed" },
  });
  w.pages.registerPage({
    id: "landing",
    ref: pageRef("landing"),
    path: "landing",
    modeId: "alpha",
    main: { kind: "panels", landing: panel },
    slots: [],
  });
  try {
    expect(navigate("landing").ok).toBe(true);
    const placement = w.layout.getActivePanel("main")!;
    const identity = placement.placementIdentity!;
    expect(identity.kind).toBe("mode");
    const generation = w.viewers.getDataGeneration(identity);
    const read = w.viewers.captureDataContext(identity);
    expect(navigate("alpha-list").ok).toBe(true);
    expect(w.host.getOpenPlacementIds().has(placement.instanceId)).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(true);
    expect(w.viewers.getDataGeneration(identity)).toBe(generation);
    expect(navigate("landing").ok).toBe(true);
    expect(w.viewers.getDataGeneration(identity)).toBe(generation);
    await w.closePlacement(identity);
    expect(read.isViewerCurrent?.()).toBe(false);
  } finally {
    await w.dispose();
  }
});

test("a contextual slot revokes the previous owner's requests without replacing its frame", async () => {
  const { w } = modePanelFixture(new Map(), true, [
    {
      id: "reader",
      ref: pageRef("reader"),
      path: "reader",
      modeId: "alpha",
      main: { kind: "panels", landing: "summary" },
      slots: ["summary", "extra"].map((id) => ({
        id,
        region: "main",
        item: { kind: "view", view: { kind: "view", id: "document" }, presence: "open" },
      })),
    },
  ]);
  const cancellation = new AbortController();
  const navigate = (parent: string) =>
    w.pageLocations.navigate({
      kind: "page",
      page: pageRef("reader"),
      parent: { kind: "page", page: pageRef(parent) },
    });
  try {
    expect(navigate("alpha").ok).toBe(true);
    const placement = w.layout
      .listPanelInstances("main")
      .find((panel) => panel.placementIdentity?.kind === "page" && panel.placementIdentity.slotId === "extra")!;
    const identity = placement.placementIdentity!;
    const read = w.viewers.captureDataContext(identity);
    const generation = w.viewers.getDataGeneration(identity);
    let runs = 0;
    const adapters = createWorkbenchWebviewHostAdapters({
      workbench: w,
      placement,
      isBackgroundRead: () => false,
      async executeCommand() {
        runs++;
      },
    });
    expect(w.pageLocations.navigate({ kind: "page", page: pageRef("alpha-list") }).ok).toBe(true);
    const pending = adapters.executeCommand({ commandId: "test.reader.command.save" }, cancellation.signal);
    void pending.catch(() => {});
    expect(navigate("alpha-list").ok).toBe(true);
    w.layout.activatePanel(placement.instanceId);
    await expect(pending).rejects.toThrow("no longer open");
    expect(runs).toBe(0);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.getDataGeneration(identity)).toBe(generation);
    const second = w.viewers.captureDataContext(identity);
    expect(second.isViewerCurrent?.()).toBe(true);
    await w.closePlacement(identity);
    expect(second.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(identity).isViewerCurrent?.()).toBe(false);

    expect(navigate("alpha").ok).toBe(true);
    expect(read.isViewerCurrent?.()).toBe(false);
    expect(w.viewers.captureDataContext(placement.placementIdentity).isViewerCurrent?.()).toBe(true);
  } finally {
    cancellation.abort();
    await w.dispose();
  }
});
