import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import {
  getDashboardExtensionsReadyProjectId,
  subscribeDashboardExtensionsReadyProject,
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
import type { ProjectSetupHandoff } from "./project-setup-handoff";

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
type Reason = "created" | "return" | "manual";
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

const unavailable = (context: WorkbenchModuleContext) =>
  context.notifications.show({
    id: "dashboard.project-opening.unavailable",
    level: "error",
    title: "Project setup couldn’t load",
    message: "Check the extension errors, then choose Open project setup.",
    actions: [{ commandId: dashboardCommandIds.openExtensions, title: "Open Extensions" }],
  });
const shouldOffer = async (ctx: WorkbenchModuleContext, command: string, reason: Reason) => {
  const status = await ctx.commands.executeCommand(command);
  if (status === "completed" || status === "skipped") return false;
  if (status === "new") return reason === "created";
  if (status === "started") return true;
  throw new Error("Invalid setup status");
};

const hasSetupFailure = (metadata: DashboardExtensionMetadata) =>
  metadata.diagnostics.some(
    (entry) =>
      entry.severity === "error" &&
      (entry.code === "invalid_project_setup" || entry.extensionId === "pstdio.onboarding") &&
      !metadata.projectSetups?.some((setup) => setup.extensionId === entry.extensionId),
  );

const resolveSetupViews = async (
  context: WorkbenchModuleContext,
  metadata: DashboardExtensionMetadata,
  reason: Reason,
  current: () => boolean,
) => {
  const setups = metadata.projectSetups ?? [];
  if (hasSetupFailure(metadata)) unavailable(context);
  const views: string[] = [];
  for (const { view, statusCommand } of setups) {
    if (!statusCommand && reason === "return") continue;
    if (statusCommand && reason !== "manual") {
      const offer = await shouldOffer(context, `${view.extensionId}.command.${statusCommand.id}`, reason).catch(
        () => undefined,
      );
      if (!current()) return [];
      if (offer === undefined) unavailable(context);
      if (!offer) continue;
    }
    views.push(`${view.extensionId}.view.${view.id}`);
  }
  return views;
};

const setupCommand = (ctx: WorkbenchModuleContext, open: (id: string) => Promise<void> | undefined) => {
  let resume: Disposable[] = [];
  const eligibleProject = () => {
    const id = getDashboardSelectedProjectId(ctx);
    if (!id || id !== getDashboardExtensionsReadyProjectId(ctx)) return;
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
export const createProjectOpeningModule = (input: { handoff?: ProjectSetupHandoff } = {}) => {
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
    if (!pending?.projectId || pending.views || getDashboardExtensionsReadyProjectId(context) !== pending.projectId)
      return;
    if (getDashboardSelectedProjectId(context) !== pending.projectId) return;
    const metadata = getCachedDashboardExtensionMetadata(pending.projectId);
    if (!metadata || pending.checking === metadata) return;
    pending.checking = metadata;
    const current = () =>
      request === pending &&
      pending.checking === metadata &&
      getDashboardExtensionsReadyProjectId(context) === pending.projectId &&
      getCachedDashboardExtensionMetadata(pending.projectId!) === metadata;
    const views = await resolveSetupViews(context, metadata, pending.reason, current);
    if (!current() || pending.views) return;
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
        checkSelection();
        syncResume();
      });
      checkSelection();
      syncResume();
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
          const allowed = new Set(
            (getCachedDashboardExtensionMetadata(pending.projectId)?.projectSetups ?? []).map(
              ({ view }) => `${view.extensionId}.view.${view.id}`,
            ),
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
