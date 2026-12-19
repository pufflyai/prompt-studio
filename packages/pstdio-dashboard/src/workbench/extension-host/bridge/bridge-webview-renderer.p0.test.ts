import { describe, expect, test } from "bun:test";
import type { HostCapabilityRegistry } from "pstdio-extensions/bridge/contract";
import type { HostEventPublisher } from "pstdio-extensions/bridge/host";
import { createWorkbench, type WorkbenchPanelInstance } from "../../model";
import { releaseViewerHosts } from "../../model/controllers/resource-viewers/viewer-host-continuity";
import { BRIDGE_WEBVIEW_RENDERER_ID, createBridgeWebviewRenderer } from "./bridge-webview-renderer";

const setupWebviewWidget = () => {
  const workbench = createWorkbench();

  workbench.layout.registerPanel({
    id: "lab.page",
    title: "Lab page",
    region: "main",
    rendererId: BRIDGE_WEBVIEW_RENDERER_ID,
    config: {
      runtimeUrl: "https://host/runtime.html",
      moduleUrl: "https://host/module.js",
      capabilities: ["commands.execute"],
    },
  });

  const widget = workbench.layout.getPanel("lab.page")!;
  const placement: WorkbenchPanelInstance = { instanceId: "lab.page", panelId: "lab.page", closable: false };

  return { workbench, widget, placement };
};

describe("createBridgeWebviewRenderer", () => {
  test("routes injected services through the shared capability factory", async () => {
    const { workbench, widget, placement } = setupWebviewWidget();
    const calls: { workbench: unknown; webviewId: string }[] = [];
    const injected = { executeCommand: async () => ({ outcome: { ok: true, status: "success", value: "injected" } }) };

    const renderer = createBridgeWebviewRenderer({
      createHostAdapters: (context) => {
        calls.push(context);
        return injected;
      },
    });

    const element = renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined }) as {
      props: { capabilities: HostCapabilityRegistry };
    };

    expect(calls).toHaveLength(1);
    expect(calls[0]?.workbench).toBe(workbench);
    expect(calls[0]?.webviewId).toBe("lab.page");
    expect(await element.props.capabilities["commands.execute"]?.({ commandId: "read" })).toMatchObject({
      outcome: { ok: true, value: "injected" },
    });
  });

  test("preserves viewer navigation context when a host supplies custom guest props", () => {
    const { workbench, widget, placement } = setupWebviewWidget();
    placement.resource = { type: "workspace", id: "scoped" };
    placement.section = { anchors: [{ id: "installation", heading: "Installation" }] };
    placement.position = { line: 12, column: 3 };
    placement.pageContext = { page: { extensionId: "lab", kind: "page", id: "page" }, params: { filter: "active" } };
    const renderer = createBridgeWebviewRenderer({ createProps: () => ({ marker: "custom" }) });

    const element = renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined }) as {
      props: { props: unknown };
    };

    expect(element.props.props).toMatchObject({
      marker: "custom",
      resource: placement.resource,
      viewLocation: {
        section: { anchors: [{ id: "installation", heading: "Installation" }] },
        position: { line: 12, column: 3 },
        pageContext: { page: { extensionId: "lab", kind: "page", id: "page" }, params: { filter: "active" } },
      },
    });
  });

  test("uses the injected createTheme factory", () => {
    const { workbench, widget, placement } = setupWebviewWidget();
    const renderer = createBridgeWebviewRenderer({
      createTheme: () => "dark",
    });

    const element = renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined }) as {
      props: { theme: unknown };
    };

    expect(element.props.theme).toBe("dark");
  });

  test("falls back to placement-derived props", () => {
    const { workbench, widget, placement } = setupWebviewWidget();
    const renderer = createBridgeWebviewRenderer();

    const element = renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined }) as {
      props: { props: unknown };
    };

    expect(element.props.props).toMatchObject({ placement, resource: placement.resource });
  });

  test("passes bridge config from the widget into the extension frame", () => {
    const { workbench, widget, placement } = setupWebviewWidget();
    const renderer = createBridgeWebviewRenderer();

    const element = renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined }) as {
      props: { view: { webview: unknown } };
    };

    expect(element.props.view.webview).toEqual({
      capabilities: ["commands.execute"],
      moduleUrl: "https://host/module.js",
      runtimeUrl: "https://host/runtime.html",
      styles: [],
    });
  });

  test("keeps one host event publisher for the same rendered webview instance", () => {
    const { workbench, widget, placement } = setupWebviewWidget();
    const hostEvents: unknown[] = [];
    const renderer = createBridgeWebviewRenderer({
      createHostAdapters: (context) => {
        hostEvents.push(context.hostEvents);
        return {};
      },
    });

    renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined });
    renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined });

    expect(hostEvents).toHaveLength(2);
    expect(hostEvents[1]).toBe(hostEvents[0]);
  });

  test.each([
    { name: "meter", region: "status", statusBar: undefined },
    { name: "popover", region: "main", statusBar: true },
  ] as const)("the status $name keeps receiving events across panel cleanup", ({ region, statusBar }) => {
    const { workbench, widget, placement } = setupWebviewWidget();
    const renderer = createBridgeWebviewRenderer();
    const render = () => {
      const element = renderer.render({
        workbench,
        panel: { ...widget, region },
        instance: placement,
        statusBar,
        refresh: () => undefined,
      }) as { props: { hostEvents: HostEventPublisher } };
      return element.props.hostEvents;
    };
    const readings: unknown[] = [];
    render().bind((event) => readings.push(event.payload));
    // Neither the meter nor its popover belongs to the page's retained panels.
    releaseViewerHosts(workbench, new Set());
    render().emit({ scope: "commands.query", payload: "new reading" });
    expect(readings).toEqual(["new reading"]);
  });
});

test("custom bridge props can explicitly override the placement resource", () => {
  const { workbench, widget, placement } = setupWebviewWidget();
  placement.resource = { type: "workspace", id: "placement" };
  const resource = { type: "workspace", id: "custom" };
  const renderer = createBridgeWebviewRenderer({ createProps: () => ({ resource }) });
  const element = renderer.render({ workbench, panel: widget, instance: placement, refresh: () => undefined }) as {
    props: { props: { resource: unknown } };
  };
  expect(element.props.props.resource).toEqual(resource);
});
