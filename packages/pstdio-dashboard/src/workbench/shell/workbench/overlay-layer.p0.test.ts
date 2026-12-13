import { describe, expect, spyOn, test } from "bun:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createWorkbench, getWorkbenchRenderers, type WorkbenchWidgetPlacement } from "../../model";
import { ViewActivityContext } from "../shared/view-activity-context";
import { WorkbenchThemeProvider } from "../theme/workbench-theme-provider";
import {
  resolveActiveOverlayPlacement,
  resolveOverlayDialogConfig,
  resolveOverlayDialogRenderState,
  resolvePageDialogLayout,
  WorkbenchOverlayLayer,
} from "./overlay-layer";

test("native dialogs receive the visibility of the workbench that owns them", async () => {
  const workbench = createWorkbench();
  const visibility: Array<boolean | undefined> = [];
  workbench.views.registerView({
    id: "native-dialog",
    title: "Native dialog",
    body: {
      kind: "react",
      render: ({ visible }) => {
        visibility.push(visible);
        return null;
      },
    },
  });
  workbench.overlays.registerOverlay({ id: "native-dialog", viewId: "native-dialog" });
  workbench.overlays.openOverlay("native-dialog");
  const layout = workbench.layout.store;
  const renderers = getWorkbenchRenderers(workbench).store;
  const layoutSnapshot = spyOn(layout, "getInitialState").mockImplementation(layout.getState);
  const rendererSnapshot = spyOn(renderers, "getInitialState").mockImplementation(renderers.getState);
  const render = (active: boolean) =>
    renderToStaticMarkup(
      createElement(
        WorkbenchThemeProvider,
        undefined,
        createElement(
          ViewActivityContext.Provider,
          { value: active },
          createElement(WorkbenchOverlayLayer, { workbench }),
        ),
      ),
    );
  try {
    render(true);
    render(false);
    expect(visibility).toEqual([true, false]);
  } finally {
    layoutSnapshot.mockRestore();
    rendererSnapshot.mockRestore();
    await workbench.dispose();
  }
});

describe("resolveOverlayDialogConfig", () => {
  test("disables dialog close interactions for placements that are not closeable", () => {
    expect(
      resolveOverlayDialogConfig(
        { closable: false },
        {
          closeOnEscape: true,
          closeOnInteractOutside: true,
        },
      ),
    ).toMatchObject({
      closeOnEscape: false,
      closeOnInteractOutside: false,
    });
  });

  test("allows escape and background close behavior to be configured separately", () => {
    expect(
      resolveOverlayDialogConfig(
        { closable: true },
        {
          closeOnEscape: false,
          closeOnInteractOutside: true,
        },
      ),
    ).toMatchObject({
      closeOnEscape: false,
      closeOnInteractOutside: true,
    });

    expect(
      resolveOverlayDialogConfig(
        { closable: true },
        {
          closeOnEscape: true,
          closeOnInteractOutside: false,
        },
      ),
    ).toMatchObject({
      closeOnEscape: true,
      closeOnInteractOutside: false,
    });
  });

  test("lets a page dialog leave its header to the view", () => {
    expect(resolveOverlayDialogConfig({ closable: true }, { showHeader: false })).toMatchObject({ showHeader: false });
    expect(resolveOverlayDialogConfig({ closable: true }, {})).not.toHaveProperty("showHeader");
  });

  test("keeps current close defaults explicit for closeable overlays", () => {
    expect(resolveOverlayDialogConfig({ closable: true }, undefined)).toMatchObject({
      closeOnEscape: true,
      closeOnInteractOutside: true,
    });
  });

  test("keeps overlay dialogs modal with focus and scroll locked", () => {
    expect(resolveOverlayDialogConfig({ closable: true }, undefined)).toMatchObject({
      modal: true,
      preventScroll: true,
      trapFocus: true,
    });
  });

  test("keeps overlay content sizing config separate from unrelated widget config", () => {
    expect(
      resolveOverlayDialogConfig(
        { closable: true },
        {
          contentHeight: "min(720px, calc(100dvh - 48px))",
          moduleUrl: "/extension.js",
        },
      ),
    ).toEqual(
      expect.objectContaining({
        contentHeight: "min(720px, calc(100dvh - 48px))",
        size: "xl",
        scrollBehavior: "inside",
      }),
    );
    expect(resolveOverlayDialogConfig({ closable: true }, { moduleUrl: "/extension.js" })).not.toHaveProperty(
      "moduleUrl",
    );
  });
});

describe("resolveOverlayDialogRenderState", () => {
  const placement = {
    widgetId: "dashboard-workbench.project-picker",
    contributionId: "dashboard-workbench.project-picker",
    title: "Projects",
    closable: true,
  };

  test("keeps a dismissed placement mounted as closed until the dialog exit completes", () => {
    expect(resolveOverlayDialogRenderState(undefined, placement)).toEqual({
      open: false,
      placement,
    });
  });

  test("prefers the active placement when an overlay reopens while a close is settling", () => {
    const activePlacement = { ...placement, title: "Projects reopened" };

    expect(resolveOverlayDialogRenderState(activePlacement, placement)).toEqual({
      open: true,
      placement: activePlacement,
    });
  });
});

test("orphan overlays stay hidden without masking live dialogs or blocking late registration", () => {
  const orphan: WorkbenchWidgetPlacement = {
    widgetId: "restored-setup",
    contributionId: "old-setup",
    viewId: "example.view.setup",
  };
  const ordinary: WorkbenchWidgetPlacement = {
    widgetId: "settings",
    contributionId: "settings",
    viewId: "example.view.settings",
  };
  expect(resolveActiveOverlayPlacement([orphan], orphan.widgetId, {})).toBeUndefined();
  expect(resolveActiveOverlayPlacement([orphan, ordinary], orphan.widgetId, { settings: {} })).toBe(ordinary);
  expect(resolveActiveOverlayPlacement([orphan, ordinary], orphan.widgetId, { settings: {}, "old-setup": {} })).toBe(
    orphan,
  );
});

test("page dialogs give fill views a bounded viewport while forms stay compact", () => {
  for (const kind of ["dataTable", "kanban", "resourceList", "tree", "file", "webview"])
    expect(resolvePageDialogLayout(true, kind)).toEqual({ fill: true, contentHeight: "70dvh", sizing: undefined });
  for (const kind of ["controls", "react"])
    expect(resolvePageDialogLayout(true, kind)).toEqual({
      fill: false,
      contentHeight: undefined,
      sizing: "content-height",
    });
  for (const kind of ["dataTable", "webview"])
    expect(resolvePageDialogLayout(false, kind)).toEqual({
      fill: false,
      contentHeight: undefined,
      sizing: undefined,
    });
});
