import { expect, test } from "bun:test";
import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { Terminal } from "@pstdio/ui/terminal";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers } from "../../model";
import { ViewContent } from "../../renderers/view-content";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import { registerWorkbenchExtensionContributions } from "../host/workbench-extension-host";
import { emptyWorkbenchExtensionMetadata } from "./extension-contributions";

const viewId = "example.console.view.shell";
const pageId = "example.console.view.page";
const metadata: WorkbenchExtensionMetadata = {
  ...emptyWorkbenchExtensionMetadata,
  views: [
    {
      id: viewId,
      localId: "shell",
      extensionId: "example.console",
      title: "Shell",
      body: { kind: "terminal", sessionHandlerId: `${viewId}.terminal.session` },
    },
  ],
};

test("a terminal in a Panel takes focus with its tab, survives a closed panel, and stops with the tab", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  // The terminal compares the focused element when it asks for focus, and the theme updates its style element.
  const previousDocument = globalThis.document;
  globalThis.document = { activeElement: null, querySelector: () => ({}) } as unknown as Document;
  const w = createWorkbench();
  const registration = registerWorkbenchExtensionContributions({
    workbench: w,
    projectId: "project",
    metadata,
    executeCommand: () => undefined,
  });
  w.views.registerView({
    id: pageId,
    title: "Page",
    content: {
      extensionId: "example.console",
      children: [
        { kind: "body" },
        { kind: "panel", id: "shell", side: "right", defaultOpen: true, view: { kind: "view", id: "shell" } },
      ],
    },
    body: { kind: "react", render: () => null },
  });
  w.modes.registerMode({ id: "project", panels: ["main", "secondary", "side"], activate() {} });
  w.pageLocations.setProject("project");
  w.shellPlacements.registerPlacement({
    id: "page",
    item: { kind: "view", view: { kind: "view", id: pageId }, presence: "closed" },
    region: "secondary",
  });
  const identity = w.shellPlacements.openPlacement({ placementId: "page", region: "secondary" });
  let kills = 0;
  w.terminal.setSessionOpener(async () => ({
    id: "session",
    write() {},
    resize() {},
    kill() {
      kills++;
    },
    onData: () => () => {},
    onExit: () => () => {},
    onError: () => () => {},
  }));
  let renderer!: ReactTestRenderer;
  try {
    await act(async () => {
      renderer = create(
        <WorkbenchThemeProvider>
          <ViewContent
            binding={getWorkbenchRenderers(w).getRenderer(pageId)!}
            input={{
              workbench: w,
              panel: { id: pageId, title: "Page", region: "secondary", rendererId: pageId },
              instance: w.layout.listPanelInstances("secondary")[0]!,
              refresh() {},
            }}
          />
        </WorkbenchThemeProvider>,
      );
    });
    const terminal = renderer.root.findByType(Terminal);
    expect(terminal.props.autoFocus).toBe(true);
    await act(async () => {
      await terminal.props.bridge.openSession({ cols: 80, rows: 24 });
    });
    const toggle = renderer.root.find((node) => node.type === "button" && node.props["aria-expanded"] === true);
    await act(async () => toggle.props.onClick({}));
    expect(renderer.root.findAllByType(Terminal)).toEqual([]);
    expect(kills).toBe(0);
    await act(async () => {
      w.closePlacement(identity);
      await Bun.sleep(0);
    });
    expect(kills).toBe(1);
  } finally {
    await act(async () => renderer?.unmount());
    registration.dispose();
    await w.dispose();
    globalThis.document = previousDocument;
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
