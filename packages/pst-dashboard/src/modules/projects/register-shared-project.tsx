import { LoadingState } from "@pstdio/ui";
import { Suspense } from "react";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { lazyPanel } from "@/shared/components/lazy-panel";
import type { WorkbenchModuleContext } from "@/workbench/public/index";

const SharedProject = lazyPanel(async () => ({
  default: (await import("./components/shared-project")).SharedProject,
}));

/** The dialog that an invite link opens for a project that is not on this device yet. */
export const registerSharedProject = (ctx: WorkbenchModuleContext) => {
  ctx.views.registerView({
    id: dashboardWidgetIds.sharedProject,
    title: "Shared project",
    body: {
      kind: "react",
      render: (input) => (
        <Suspense fallback={<LoadingState />}>
          <SharedProject key={input.instance.resource?.id} input={input} />
        </Suspense>
      ),
    },
  });
  ctx.overlays.registerOverlay({
    id: dashboardWidgetIds.sharedProject,
    viewId: dashboardWidgetIds.sharedProject,
    config: { size: "sm", placement: "center", closeOnInteractOutside: false },
  });
};
