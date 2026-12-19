import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import type { Disposable, WorkbenchModuleContext } from "@/workbench/public/index";

const pending = new WeakMap<WorkbenchModuleContext["pageLocations"], () => void>();

/** Cancel the pending link lookup, as a newer link activation does. */
export const cancelDashboardNavigation = (ctx: Pick<WorkbenchModuleContext, "pageLocations">) =>
  pending.get(ctx.pageLocations)?.();

export const beginDashboardNavigation = (
  ctx: Pick<WorkbenchModuleContext, "pageLocations" | "pages" | "navigation" | "context">,
  projectId: string,
) => {
  cancelDashboardNavigation(ctx);
  const controller = new AbortController();
  const subscriptions: Disposable[] = [];
  let active = true;
  const dispose = () => {
    if (!active) return;
    active = false;
    controller.abort();
    for (const subscription of subscriptions) subscription.dispose();
    if (pending.get(ctx.pageLocations) === dispose) pending.delete(ctx.pageLocations);
  };
  // An href is reported when its opener finishes, which can be after a newer link began.
  // The href opener cancels pending lookups when it starts instead.
  subscriptions.push(
    ctx.pageLocations.onDidNavigate(dispose),
    ctx.navigation.onDidOpenTarget((target) => {
      if (target.kind !== "href") dispose();
    }),
  );
  subscriptions.push({
    dispose: ctx.pageLocations.historyStore.subscribe(() => {
      if (!ctx.pages.store.getState().location) dispose();
    }),
  });
  subscriptions.push({
    dispose: subscribeDashboardSelectedProject(ctx, () => {
      if (getDashboardSelectedProjectId(ctx) !== projectId) dispose();
    }),
  });
  pending.set(ctx.pageLocations, dispose);
  return {
    signal: controller.signal,
    isCurrent: () => active && getDashboardSelectedProjectId(ctx) === projectId,
    dispose,
  };
};
