import { LoadingState } from "@pstdio/ui";
import { Suspense } from "react";
import { workbenchText } from "@/i18n/workbench-text";
import { getDashboardQueryClient } from "@/lib/query-client";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { lazyPanel } from "@/shared/components/lazy-panel";
import { getProjectExtensionQueries } from "@/shared/extensions/project-extension-queries";
import {
  dashboardNavigationSections,
  registerDashboardNavigationContribution,
} from "@/shared/workbench/dashboard-navigation-contribution";
import type { WorkbenchLayout, WorkbenchModuleContext, WorkbenchPanelRenderInput } from "@/workbench/public/index";
import { useWorkbenchStore, WORKBENCH_SETTINGS_WIDGET_ID } from "@/workbench/public/react";
import { isIndividualExtension } from "./components/extension-filters";

const ExtensionsPanel = lazyPanel(async () => ({
  default: (await import("./components/extensions-panel")).ExtensionsPanel,
}));

const ExtensionsDialog = (props: { input: WorkbenchPanelRenderInput }) => {
  const { input } = props;
  const projectId = useWorkbenchStore(input.workbench.context.store, (state) => {
    const value = state.values[dashboardSelectedProjectIdContextKey];
    return typeof value === "string" ? value : undefined;
  });
  return (
    <Suspense fallback={<LoadingState />}>
      <ExtensionsPanel key={projectId} projectId={projectId} settingsInput={input} />
    </Suspense>
  );
};

export const closeExtensionsDialog = (ctx: WorkbenchModuleContext) => {
  const { widgets } = ctx.layout.getLayout().regions.overlay;
  const index = widgets.findIndex((widget) => widget.viewId === dashboardWidgetIds.extensions);
  if (index < 0) return;
  // Only dismiss Settings and shortcuts opened above Extensions. A dialog
  // already underneath it still belongs to the underlying page.
  for (const widget of widgets.slice(index + 1).reverse()) {
    if (widget.viewId === WORKBENCH_SETTINGS_WIDGET_ID || widget.viewId === dashboardWidgetIds.shortcutHelp)
      ctx.overlays.closeOverlay(widget.widgetId);
  }
  ctx.overlays.closeOverlay(widgets[index]!.widgetId);
};

// A tool can replace the page beneath the dialog when it registers or is disabled.
// Keep the live overlay in this project, never a copy saved with a previous page.
const followProjectPages = (ctx: WorkbenchModuleContext) => {
  let live: WorkbenchLayout["regions"]["overlay"] | undefined;
  const reconcile = () => {
    const layout = ctx.layout.getLayout();
    const overlay = live;
    live = undefined;
    if (overlay) {
      ctx.layout.restoreLayout({ ...layout, regions: { ...layout.regions, overlay } });
      return;
    }
    closeExtensionsDialog(ctx);
  };
  reconcile();
  ctx.layout.onWillChangePersistenceScope((next) => {
    const projectId = ctx.context.get(dashboardSelectedProjectIdContextKey);
    const overlay = ctx.layout.getLayout().regions.overlay;
    if (
      projectId &&
      (next === `project/${projectId}` || next?.startsWith(`project/${projectId}/`)) &&
      overlay.widgets.some((widget) => widget.viewId === dashboardWidgetIds.extensions)
    )
      live = overlay;
  });
  ctx.layout.onDidChangePersistenceScope(reconcile);
};

export const registerExtensionsDialog = (ctx: WorkbenchModuleContext) => {
  followProjectPages(ctx);
  ctx.commands.registerCommand(
    {
      id: dashboardCommandIds.openExtensions,
      get label() {
        return workbenchText("openExtensions");
      },
      category: "Extensions",
    },
    {
      execute: (args) => {
        const input = args as { resolveInstanceId?: string; extensionId?: string; projectId?: string } | undefined;
        const current = input?.projectId === ctx.context.get(dashboardSelectedProjectIdContextKey) ? input : undefined;
        let id: string | undefined;
        if (typeof current?.extensionId === "string") id = `extension:${current.extensionId}`;
        if (typeof current?.resolveInstanceId === "string") id = `resolve:${current.resolveInstanceId}`;
        return ctx.overlays.openOverlay(dashboardWidgetIds.extensions, {
          title: workbenchText("extensions"),
          resource:
            id === undefined
              ? undefined
              : { type: "extension", extensionId: "pstdio", projectId: current?.projectId, id },
        });
      },
    },
  );
  ctx.resources.registerKind({
    kind: "extension",
    extensionId: "pstdio",
    label: workbenchText("extension"),
    icon: "tool-case",
    resolve: (resource) => {
      const projectId = resource.projectId ?? ctx.context.get(dashboardSelectedProjectIdContextKey);
      if (typeof projectId !== "string") return resource;
      const queries = getProjectExtensionQueries(projectId);
      const complete = queries.extensions.getSnapshot().data;
      const installed = (queries.installed.getSnapshot().data ?? complete)?.extensions.find(
        (entry) => resource.id === `installed:${entry.id}`,
      );
      const available = complete?.marketplace.find((entry) => resource.id === `marketplace:${entry.installName}`);
      const extension = installed ?? available;
      if (!extension) return resource;
      return {
        ...resource,
        label: isIndividualExtension(extension) ? extension.displayName : workbenchText("extensions"),
      };
    },
    subscribe: (listener) =>
      getDashboardQueryClient()
        .getQueryCache()
        .subscribe((event) => {
          // Creating and observing queries happens during render; only changed extension data can rename a resource.
          if (event.type !== "updated" && event.type !== "removed") return;
          if (event.type === "updated" && event.action.type !== "success") return;
          if (event.query.queryKey[0] === "pstdio" && event.query.queryKey[6] === "extensions.list") listener();
        }),
  });
  ctx.views.registerView({
    id: dashboardWidgetIds.extensions,
    title: workbenchText("extensions"),
    body: {
      kind: "react",
      render: (input) => <ExtensionsDialog input={input} />,
    },
  });
  ctx.overlays.registerOverlay({
    id: dashboardWidgetIds.extensions,
    viewId: dashboardWidgetIds.extensions,
    config: {
      size: "xl",
      contentHeight: "88dvh",
      contentWidth: "94vw",
      contentMaxWidth: "5xl",
    },
  });
  const target = { kind: "command", commandId: dashboardCommandIds.openExtensions } as const;
  ctx.keybindings.registerKeybinding({
    action: target,
    keybinding: "Alt+Shift+O",
    label: workbenchText("extensions"),
  });
  ctx.keybindings.registerKeybinding({
    action: target,
    keybinding: "E",
    layer: "go",
    label: workbenchText("extensions"),
  });
  const sections = () => [
    {
      ...dashboardNavigationSections.footer,
      nodes: [
        {
          id: "extensions",
          label: workbenchText("extensions"),
          icon: "tool-case",
          canHide: true,
          target,
        },
      ],
    },
  ];
  registerDashboardNavigationContribution(ctx, {
    id: "dashboard.extensions.footer",
    modes: ["project"],
    slot: "footer",
    getStructure: sections,
    getSections: sections,
  });
};
