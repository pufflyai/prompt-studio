import { dashboardCommandIds } from "@/shared/app/commands";
import { resolveDashboardStorage } from "@/shared/app/dashboard-storage";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import {
  failedExtensionRead,
  getDashboardExtensionsReadyProjectId,
  subscribeDashboardExtensionsReadyProject,
  subscribeExtensionReadFailure,
} from "@/shared/extensions/extension-readiness";
import {
  type DashboardExtensionMetadata,
  getCachedDashboardExtensionMetadata,
  subscribeDashboardExtensionMetadata,
} from "@/shared/extensions/workbench-extension-contributions";
import {
  type Disposable,
  type WorkbenchModuleContext,
  type WorkbenchModuleContribution,
  workbenchCommandPaletteMenuPath,
} from "@/workbench/public/index";
import type { WorkbenchStorageLike } from "@/workbench/public/storage";
import type { ProjectSetupHandoff } from "./project-setup-handoff";
import { type Reason, reportSetupFailure, resolveSetupViews } from "./setup-eligibility";

const setupOverlayPrefix = "dashboard.project-opening.setup.";
const ownedContributionPrefix = `workbench.overlay.${encodeURIComponent(setupOverlayPrefix)}`;
const overlayConfig = {
  placement: "center" as const,
  scrollBehavior: "inside" as const,
  closeOnInteractOutside: false,
  contentWidth: "2xl",
  contentHeight: "xl",
  contentMaxWidth: "calc(100vw - {spacing.xl})",
  contentMaxHeight: "calc(100dvh - {spacing.xl})",
};

type OpeningRequest = {
  reason: Reason;
  checking?: DashboardExtensionMetadata;
  projectId?: string;
  instanceId?: string;
  views?: string[];
  viewId?: string;
  registrations: { dispose(): void }[];
  finish(): void;
};

const setupCommand = (ctx: WorkbenchModuleContext, open: (id: string) => Promise<void> | undefined) => {
  let resume: Disposable[] = [];
  const eligibleProject = () => {
    const id = getDashboardSelectedProjectId(ctx);
    if (!id) return;
    if (getCachedDashboardExtensionMetadata(id)?.projectSetups?.length) return id;
  };
  const syncResume = () => {
    if (!eligibleProject()) {
      for (const item of resume.splice(0).reverse()) item.dispose();
      return;
    }
    if (resume.length) return;
    const id = dashboardCommandIds.openProjectSetup;
    resume = [
      ctx.commands.registerCommand(
        { id, label: "Open project setup", category: "Projects", icon: "Sparkles" },
        {
          execute: () => {
            const projectId = eligibleProject();
            if (projectId) return open(projectId);
          },
        },
      ),
      ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, { commandId: id, order: 7 }),
    ];
  };
  return {
    syncResume,
    dispose: () => {
      for (const item of resume.reverse()) item.dispose();
    },
  };
};

// Owns only a single explicit project-opening request. Enabled extensions own setup content/state.
export const createProjectOpeningModule = (
  input: { handoff?: ProjectSetupHandoff; storage?: WorkbenchStorageLike } = {},
) => {
  const intent = setupIntent(input.storage);
  let context: WorkbenchModuleContext;
  let request: OpeningRequest | undefined;
  let cleaning = false;
  const removeOrphans = (keep?: string) => {
    if (cleaning) return;
    cleaning = true;
    try {
      for (const placement of context.layout.getLayout().regions.overlay.widgets)
        if (placement.contributionId.startsWith(ownedContributionPrefix) && placement.widgetId !== keep)
          context.overlays.closeOverlay(placement.widgetId);
    } finally {
      cleaning = false;
    }
  };
  const exists = (id: string) =>
    context.layout.listPanelInstances("overlay").some(({ instanceId }) => instanceId === id);
  const close = () => {
    const previous = request;
    request = undefined;
    if (!previous) return;
    if (previous.instanceId) context.overlays.closeOverlay(previous.instanceId);
    for (const registration of previous.registrations) registration.dispose();
    previous.finish();
  };
  const present = (pending: OpeningRequest, viewId: string) => {
    pending.instanceId = context.overlays.openOverlay(`${setupOverlayPrefix}${viewId}`, { title: "Setup" });
  };
  const next = (pending: OpeningRequest) => {
    const oldId = pending.instanceId;
    pending.instanceId = undefined;
    if (oldId) context.overlays.closeOverlay(oldId);
    const viewId = pending.views?.shift();
    if (!viewId) {
      close();
      return;
    }
    pending.viewId = viewId;
    pending.registrations.push(
      context.overlays.registerOverlay({
        id: `${setupOverlayPrefix}${viewId}`,
        viewId,
        closable: true,
        config: overlayConfig,
      }),
    );
    present(pending, viewId);
    pending.finish();
  };
  const ready = async () => {
    const pending = request;
    if (!pending?.projectId || pending.views || getDashboardSelectedProjectId(context) !== pending.projectId) return;
    if (failedExtensionRead(context, pending.projectId)) {
      offerRetry(context);
      pending.finish();
      return;
    }
    if (getDashboardExtensionsReadyProjectId(context) !== pending.projectId) return;
    const metadata = getCachedDashboardExtensionMetadata(pending.projectId);
    if (!metadata || pending.checking === metadata) return;
    pending.checking = metadata;
    const current = () =>
      request === pending &&
      pending.checking === metadata &&
      getDashboardExtensionsReadyProjectId(context) === pending.projectId &&
      getCachedDashboardExtensionMetadata(pending.projectId!) === metadata;
    context.notifications.dismiss("dashboard.project-opening.retry");
    const projectId = pending.projectId;
    const { views, failed } = await resolveSetupViews(context, metadata, pending.reason, current, intent(projectId));
    if (!current() || pending.views) return;
    // Retain the request across a reload before the webview records its first step.
    if (views.length || !failed) intent(projectId, views.length > 0);
    pending.views = views;
    next(pending);
  };
  const begin = (reason: Reason) => {
    close();
    const completion = Promise.withResolvers<void>();
    const pending: OpeningRequest = { reason, registrations: [], finish: () => completion.resolve() };
    request = pending;
    return { pending, completion: completion.promise };
  };
  const show = (projectId: string, reason: Reason) => {
    const { pending, completion } = begin(reason);
    pending.projectId = projectId;
    void ready();
    return completion;
  };
  const open = async (project: Promise<{ id: string; created?: boolean }>) => {
    const { pending, completion } = begin("created");
    try {
      const opened = await project;
      if (request !== pending) return;
      // Existing folders only resume a setup that its owner reports as interrupted.
      const reason = opened.created ? "created" : "return";
      if (opened.created) intent(opened.id, true);
      pending.reason = reason;
      pending.projectId = opened.id;
      if (input.handoff) {
        close();
        input.handoff.hand(opened.id, reason);
        return;
      }
      // Selection happens in the creator after this promise resolves; registration may finish later.
      void ready();
      await completion;
    } catch {
      if (request === pending) close();
      // The project creator owns its recoverable error beside the folder picker.
    }
  };
  const module = {
    id: "dashboard.project-opening",
    activate(ctx) {
      context = ctx;
      // Requests are transient: a saved placement has no live owner after reload.
      removeOrphans();
      let rotating = false;
      let scopeRequest: OpeningRequest | undefined;
      const before = ctx.layout.onWillChangePersistenceScope(() => {
        if (request?.instanceId && !exists(request.instanceId)) close();
        scopeRequest = request;
        rotating = true;
      });
      const after = ctx.layout.onDidChangePersistenceScope(() => {
        const pending = scopeRequest;
        scopeRequest = undefined;
        if (pending && request === pending && pending.instanceId && pending.viewId && !exists(pending.instanceId))
          present(pending, pending.viewId);
        removeOrphans(request?.instanceId);
        rotating = false;
      });
      const checkSelection = () => {
        const projectId = getDashboardSelectedProjectId(ctx);
        if (request && projectId !== request.projectId) close();
        if (!projectId) return;
        const reason = input.handoff?.take(projectId);
        if (reason && !request?.instanceId) void show(projectId, reason);
        else if (!request) void show(projectId, "return");
        else void ready();
      };
      const unsubscribeHandoff = input.handoff?.subscribe((id) => {
        if (getDashboardSelectedProjectId(ctx) === id) checkSelection();
      });
      const { syncResume, dispose } = setupCommand(ctx, (id) => (request?.instanceId ? undefined : show(id, "manual")));
      const selection = subscribeDashboardSelectedProject(ctx, () => {
        ctx.notifications.dismiss("dashboard.project-opening.unavailable");
        ctx.notifications.dismiss("dashboard.project-opening.retry");
        checkSelection();
        syncResume();
      });
      checkSelection();
      syncResume();
      const failure = subscribeExtensionReadFailure(ctx, () => void ready());
      const registration = subscribeDashboardExtensionsReadyProject(ctx, () => {
        syncResume();
        if (request && !request.views) request.checking = undefined;
        void ready();
      });
      const metadata = subscribeDashboardExtensionMetadata(
        () => {
          syncResume();
          const pending = request;
          if (!pending) removeOrphans();
          if (!pending?.projectId) return;
          if (!pending.views) {
            void ready();
            return;
          }
          const catalog = getCachedDashboardExtensionMetadata(pending.projectId);
          if (catalog) reportSetupFailure(ctx, catalog);
          const allowed = new Set(
            (catalog?.projectSetups ?? []).map(({ view }) => `${view.extensionId}.view.${view.id}`),
          );
          pending.views = pending.views.filter((viewId) => allowed.has(viewId));
          if (pending.viewId && !allowed.has(pending.viewId)) next(pending);
        },
        undefined,
        () => request?.projectId ?? getDashboardSelectedProjectId(ctx),
      );
      const layout = ctx.layout.store.subscribe(() => {
        if (!rotating && !request?.views) removeOrphans();
        const pending = request;
        if (!rotating && pending?.instanceId && !exists(pending.instanceId)) {
          if (pending.views) next(pending);
          else close();
        }
      });
      return [
        {
          dispose() {
            close();
            dispose();
            unsubscribeHandoff?.();
            selection();
            failure();
            registration();
            metadata();
            layout();
            before.dispose();
            after.dispose();
          },
        },
      ];
    },
  } satisfies WorkbenchModuleContribution;
  return { module, open };
};

const offerRetry = (context: WorkbenchModuleContext) =>
  context.notifications.show({
    id: "dashboard.project-opening.retry",
    level: "warning",
    title: "Project setup couldn’t load",
    actions: [{ commandId: dashboardCommandIds.retryProjectTools, title: "Retry" }],
  });

// This marker bridges the gap before the extension can write progress. It must
// survive secondary desktop windows, which have window-local layout storage.
const setupIntent = (provided?: WorkbenchStorageLike) => {
  let storage = provided;
  return (projectId: string, value?: boolean) => {
    const key = `dashboard:setup:${projectId}`;
    try {
      storage ??= resolveDashboardStorage(undefined);
      if (value === undefined) return storage.getItem(key) === "pending";
      if (value) {
        storage.setItem(key, "pending");
      } else {
        if (storage.getItem(key)) storage.removeItem?.(key);
      }
    } catch {
      // Storage may be full or denied. The current setup must still open.
    }
    return false;
  };
};
