import { LoadingState } from "@pstdio/ui";
import { Suspense } from "react";
import { workbenchText } from "@/i18n/workbench-text";
import { getDashboardQueryClient } from "@/lib/query-client";
import { dashboardCommandIds } from "@/shared/app/commands";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { dashboardExtensionDetailPage, dashboardExtensionsPage } from "@/shared/app/resources";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { lazyPanel } from "@/shared/components/lazy-panel";
import { getProjectExtensionQueries } from "@/shared/extensions/project-extension-queries";
import {
  dashboardNavigationSections,
  registerDashboardNavigationContribution,
} from "@/shared/workbench/dashboard-navigation-contribution";
import type { WorkbenchModuleContext, WorkbenchPanelRenderInput } from "@/workbench/public/index";
import { useWorkbenchStore } from "@/workbench/public/react";
import { isIndividualExtension } from "./components/extension-filters";
import { ExtensionsPageHeader } from "./components/extensions-page-header";

const ExtensionsPanel = lazyPanel(async () => ({
  default: (await import("./components/extensions-panel")).ExtensionsPanel,
}));

const ExtensionsPage = (props: { input: WorkbenchPanelRenderInput }) => {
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

export const registerExtensionsPage = (ctx: WorkbenchModuleContext) => {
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
        const input = args as { resolveInstanceId?: string; projectId?: string } | undefined;
        const resolveInstanceId =
          input?.projectId === ctx.context.get(dashboardSelectedProjectIdContextKey)
            ? input?.resolveInstanceId
            : undefined;
        ctx.pageLocations.navigate({
          kind: "page",
          page: typeof resolveInstanceId === "string" ? dashboardExtensionDetailPage : dashboardExtensionsPage,
          ...(typeof resolveInstanceId === "string" && {
            resource: { type: "extension", extensionId: "pstdio", id: `resolve:${resolveInstanceId}` },
          }),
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
    header: { viewId: `${dashboardWidgetIds.extensions}.header` },
    body: {
      kind: "react",
      render: (input) => <ExtensionsPage input={input} />,
    },
  });
  ctx.views.registerView({
    id: `${dashboardWidgetIds.extensions}.header`,
    title: workbenchText("extensionControls"),
    body: { kind: "react", render: (input) => <ExtensionsPageHeader input={input} /> },
  });
  ctx.pages.registerPage({
    id: "extensions",
    ref: dashboardExtensionsPage,
    title: workbenchText("extensions"),
    icon: "tool-case",
    path: "extensions",
    modeId: "project",
    main: {
      kind: "view",
      cardinality: "one",
      presentation: "page",
      view: { kind: "view", id: dashboardWidgetIds.extensions },
    },
    slots: [],
  });
  ctx.views.registerView({
    id: `${dashboardWidgetIds.extensions}.detail`,
    title: workbenchText("extension"),
    body: { kind: "react", render: (input) => <ExtensionsPage input={input} /> },
  });
  ctx.pages.registerPage({
    id: "extension-detail",
    ref: dashboardExtensionDetailPage,
    title: workbenchText("extension"),
    path: "extensions/detail",
    parentId: "extensions",
    modeId: "project",
    resource: { kinds: [{ kind: "resource-kind", extensionId: "pstdio", id: "extension" }] },
    main: {
      kind: "view",
      cardinality: "one",
      presentation: "page",
      view: { kind: "view", id: `${dashboardWidgetIds.extensions}.detail` },
    },
    slots: [],
  });
  ctx.keybindings.registerKeybinding({
    action: { kind: "page", page: dashboardExtensionsPage },
    keybinding: "Alt+Shift+O",
    label: workbenchText("extensions"),
  });
  ctx.keybindings.registerKeybinding({
    action: { kind: "page", page: dashboardExtensionsPage },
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
          target: { kind: "page" as const, page: dashboardExtensionsPage },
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
