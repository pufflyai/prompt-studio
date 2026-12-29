import { expect, test } from "bun:test";
import { lazy, Suspense } from "react";
import { renderToString } from "react-dom/server";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { createWorkbench, getWorkbenchRenderers, type WorkbenchPanelRenderInput } from "../model";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { BoundView, ViewEnvironment } from "./view-content";

// React's server renderer never waits, and says so where a view's code is missing.
const waiting = "server rendering aborted";
const Never = lazy(() => new Promise<never>(() => {}));

test("built-in views opened after startup do not wait for their code", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const workbench = createWorkbench();
  const bodies = [
    { kind: "kanban" as const, attributes: [], executeQuery: () => [] },
    { kind: "resourceList" as const, attributes: [], executeQuery: () => [] },
    { kind: "dataTable" as const, columns: [], executeQuery: () => ({ rows: [] }) },
    { kind: "controls" as const, executeQuery: () => ({}) },
  ];
  let root: ReactTestRenderer | undefined;
  try {
    expect(
      renderToString(
        <Suspense>
          <Never />
        </Suspense>,
      ),
    ).toContain(waiting);
    await act(async () => {
      root = create(<ViewEnvironment workbench={workbench}>{null}</ViewEnvironment>);
    });
    await Bun.sleep(600);
    // Wait for the same modules, so a slow machine cannot open a view before its code arrives.
    await Promise.all([
      import("./kanban/kanban-view"),
      import("./resource-list/resource-list-view"),
      import("./data-table/data-table-view"),
      import("./controls/controls-view"),
    ]);
    await Bun.sleep(0);
    for (const body of bodies) {
      const id = body.kind;
      workbench.views.registerView({ id, title: id, body });
      const input = {
        workbench,
        visible: true,
        panel: { id, title: id, region: "main", rendererId: id },
        instance: { instanceId: id, panelId: id, viewId: id, closable: true },
        refresh() {},
      } as WorkbenchPanelRenderInput;
      const html = renderToString(
        <WorkbenchThemeProvider>
          <BoundView binding={getWorkbenchRenderers(workbench).getRenderer(id)!} input={input} />
        </WorkbenchThemeProvider>,
      );
      expect({ id, waiting: html.includes(waiting) }).toEqual({ id, waiting: false });
    }
  } finally {
    await act(async () => root?.unmount());
    await workbench.dispose();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
