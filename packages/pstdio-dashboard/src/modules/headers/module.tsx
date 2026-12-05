import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import type { WorkbenchModuleContext, WorkbenchModuleContribution } from "../../workbench/model";
import { WorkbenchBreadcrumbView } from "../../workbench/shell/breadcrumb/breadcrumb-view";
import { registerCopyPageLink } from "./copy-page-link";

const registerHeaders = (ctx: WorkbenchModuleContext) => {
  ctx.views.registerView({
    id: dashboardWidgetIds.projectHeader,
    title: "Project navigation",
    body: {
      kind: "react",
      render: ({ workbench }) => <WorkbenchBreadcrumbView workbench={workbench} />,
    },
  });
  ctx.shellPlacements.registerPlacement({
    id: dashboardWidgetIds.projectHeader,
    item: {
      kind: "view",
      presence: "fixed",
      view: {
        kind: "view",
        id: dashboardWidgetIds.projectHeader,
      },
    },
    region: "nav",
  });
};
export const createHeadersModule = () =>
  ({
    id: "dashboard.headers",
    activate(ctx) {
      registerHeaders(ctx);
      registerCopyPageLink(ctx);
    },
  }) satisfies WorkbenchModuleContribution;
