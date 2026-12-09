import type { PageLocation } from "@pstdio/sdk/extensions";
import { isInitialCollectionsSyncComplete } from "@/lib/sync/collections";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import type { DashboardProjectSelectionPersistence } from "@/shared/app/project-selection-persistence";
import {
  getDashboardExtensionsReadyProjectId,
  getDashboardExtensionsRegisteredProjectId,
  subscribeDashboardExtensionsReadyProject,
  subscribeDashboardExtensionsRegisteredProject,
} from "@/shared/extensions/extension-readiness";
import { subscribeDashboardData } from "@/shared/sync/dashboard-rows";
import { batchWorkbenchChanges, type WorkbenchModuleContribution } from "@/workbench/public/index";
import { openDashboardSidePanel } from "./sessions/bubble/open-side-panel";

interface CreateBootstrapModuleInput {
  isInitialSyncComplete?: () => boolean;
  projectSelectionPersistence?: DashboardProjectSelectionPersistence;
  openInitialSideChat?: boolean;
}

const isCorePageLocation = (location: PageLocation | undefined) => {
  if (!location) return false;
  while (location) {
    if (location.page.extensionId !== "pstdio") return false;
    location = location.parent;
  }
  return true;
};

export const createBootstrapModule = (input: CreateBootstrapModuleInput = {}) =>
  ({
    id: "dashboard.bootstrap",
    activate(ctx) {
      const isInitialSyncComplete = input.isInitialSyncComplete ?? isInitialCollectionsSyncComplete;
      ctx.context.set("project.open", true);

      let generation = 0;
      let waitingUnsubscribe: (() => void) | undefined;
      let selectionUnsubscribe: (() => void) | undefined;
      let openInitialSideChat = input.openInitialSideChat ?? false;

      const startInitialSideChat = () => {
        const projectId = getDashboardSelectedProjectId(ctx);
        if (!openInitialSideChat || !projectId || getDashboardExtensionsReadyProjectId(ctx) !== projectId) return;
        openInitialSideChat = false;
        if (!ctx.shell.getPanelPolicy("side").canOpen || ctx.sidePanel.getMode() !== "closed") return;
        void openDashboardSidePanel(ctx, "attached").catch((error) => reportWorkbenchError(error, projectId));
      };

      const disposePending = () => {
        waitingUnsubscribe?.();
        waitingUnsubscribe = undefined;
        selectionUnsubscribe?.();
        selectionUnsubscribe = undefined;
      };

      const enterProjectSelection = () => {
        ctx.pageLocations.clearProject();
        ctx.modes.setActiveMode("project-selection");
      };

      const bootSelectedProject = () => {
        const run = ++generation;
        disposePending();
        const projectId = getDashboardSelectedProjectId(ctx);
        if (!projectId) {
          if (input.projectSelectionPersistence?.getSelectedProjectId() && !isInitialSyncComplete()) {
            selectionUnsubscribe = subscribeDashboardData(() => {
              if (run !== generation) return;
              const persistedProjectId = input.projectSelectionPersistence?.getSelectedProjectId();
              if (!getDashboardSelectedProjectId(ctx) && persistedProjectId && !isInitialSyncComplete()) {
                return;
              }
              bootSelectedProject();
            });
            return;
          }
          enterProjectSelection();
          return;
        }

        ctx.pageLocations.setProject(projectId);
        ctx.modes.setActiveMode("project");
        let attempted = false;
        const attemptBoot = () => {
          // Registered extension pages may still belong to the previous project.
          // Restore only core page paths before this project's metadata arrives,
          // preserving extension URLs and saved parents until their pages register.
          // This project's registered pages can serve a URL while a newer catalog read
          // loads; a URL they cannot serve waits for that newest read.
          const location = ctx.pageLocations.getBootLocation(projectId);
          // A failed boot leaves the saved location in place. Tools that load later, such as
          // ones enabled by an upgrade, can serve it, so retry once it resolves.
          if (attempted && !location) return;
          const registered = getDashboardExtensionsRegisteredProjectId(ctx) === projectId && location !== undefined;
          if (getDashboardExtensionsReadyProjectId(ctx) !== projectId && !registered && !isCorePageLocation(location)) {
            return;
          }
          attempted = true;
          batchWorkbenchChanges(() => {
            const overlay = ctx.layout.getLayout().regions.overlay;
            ctx.pageLocations.boot(projectId);
            if (overlay.widgets.length) {
              const layout = ctx.layout.getLayout();
              ctx.layout.restoreLayout({ ...layout, regions: { ...layout.regions, overlay } });
            }
          });
        };
        const boot = () => {
          if (run !== generation || getDashboardSelectedProjectId(ctx) !== projectId) return false;
          // A user can navigate through the core shell while an extension URL waits.
          // That committed location takes precedence over the delayed restore.
          if (!ctx.pages.store.getState().location) attemptBoot();
          if (!ctx.pages.store.getState().location) return false;
          waitingUnsubscribe?.();
          waitingUnsubscribe = undefined;
          return true;
        };

        if (!boot()) {
          const registered = subscribeDashboardExtensionsRegisteredProject(ctx, boot);
          const ready = subscribeDashboardExtensionsReadyProject(ctx, boot);
          // Same-project re-registration keeps the registered project unchanged; new pages are the signal.
          const pages = ctx.pages.store.subscribeSelector((state) => state.pages, boot);
          waitingUnsubscribe = () => {
            registered();
            ready();
            pages();
          };
        }
      };

      bootSelectedProject();
      startInitialSideChat();
      const unsubscribeReady = subscribeDashboardExtensionsReadyProject(ctx, startInitialSideChat);
      const unsubscribeProject = subscribeDashboardSelectedProject(ctx, () => {
        bootSelectedProject();
        startInitialSideChat();
      });

      return {
        dispose() {
          generation += 1;
          disposePending();
          unsubscribeProject();
          unsubscribeReady();
        },
      };
    },
  }) satisfies WorkbenchModuleContribution;
