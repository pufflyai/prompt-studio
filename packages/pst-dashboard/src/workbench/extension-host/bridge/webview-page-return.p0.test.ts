import { expect, test } from "bun:test";
import { modePanelFixture, pageRef } from "../../model/controllers/page-runtime/mode-panel-state.fixture";
import {
  createResourceViewerFixture,
  viewerPage,
} from "../../model/controllers/resource-viewers/resource-viewer-test-fixture";
import { toPanelInstance } from "../../model/registries/layout/panel-api";
import { executeWorkbenchExtensionCommandResponse } from "../host/workbench-extension-command";
import { getBridgeWebviewHostEventPublisher } from "./bridge-webview-renderer";
import { createWorkbenchWebviewHostAdapters } from "./webview-host-capabilities";

test("a pinned webview defers new writes while its page is away", async () => {
  const { w, openMain, other } = createResourceViewerFixture();
  const cancellation = new AbortController();
  try {
    await openMain("pinned");
    const placement = toPanelInstance(w.pages.getContent()!);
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
  } finally {
    cancellation.abort();
    await w.dispose();
  }
});

test.each([
  "another resource",
  "a hidden companion",
])("a deferred write preserves the view after selecting %s", async (destination) => {
  const { w, openMain, other } = createResourceViewerFixture();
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
    const placement = toPanelInstance(w.pages.getContent()!);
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
    if (destination === "another resource") await openMain("another");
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
  const { w, openMain, other } = createResourceViewerFixture();
  const cancellation = new AbortController();
  try {
    await openMain("pinned");
    const adapters = createWorkbenchWebviewHostAdapters({
      workbench: w,
      placement: toPanelInstance(w.pages.getContent()!),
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

test("a resource page keeps the same read authority while it is hidden", async () => {
  const { w, navigate } = modePanelFixture(new Map(), true, [
    {
      id: "reader",
      ref: pageRef("reader"),
      path: "reader",
      modeId: "alpha",
      parentId: "alpha",
      resource: { kinds: [{ kind: "resource-kind", id: "document" }] },
      view: { kind: "view", id: "document" },
    },
  ]);
  try {
    expect(navigate("reader", "a").ok).toBe(true);
    const placement = toPanelInstance(w.pages.getContent()!);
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
