import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { reportWorkbenchError } from "@/lib/workbench-error-report";
import { resolveDashboardStorage } from "@/shared/app/dashboard-storage";
import { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";
import { createDashboardPageLocationBrowser, readPageUrlProjectId } from "@/shared/app/page-location-browser";
import {
  createDashboardProjectSelectionPersistence,
  type DashboardProjectSelectionPersistence,
} from "@/shared/app/project-selection-persistence";
import { migrateLegacyTerminalLayout } from "@/shared/terminal/legacy-terminal-layout";
import { openInitialExtensionLink, readExtensionLink } from "@/shared/workbench/extension-link";
import { migrateProjectPanelLayout } from "@/shared/workbench/project-panel-layout";
import { createWorkbench, type SettingsRegistry, type WorkbenchPageLocationBrowser } from "@/workbench/public/index";
import { WORKBENCH_TERMINAL_PANEL_SIZE } from "@/workbench/public/react";
import { createLocalStorageWorkbenchPersistence, type WorkbenchStorageLike } from "@/workbench/public/storage";
import { createBootstrapModule } from "./modules/bootstrap";
import { createCommandPaletteModule } from "./modules/command-palette/module";
import { createExtensionsModule } from "./modules/extensions/module";
import { createHeadersModule } from "./modules/headers/module";
import { createHelpModule } from "./modules/help/module";
import { createKeyboardShortcutsModule } from "./modules/keyboard-shortcuts/module";
import { createNotificationsModule } from "./modules/notifications/module";
import { createPerformanceModule } from "./modules/performance/module";
import type { PerformanceMonitoringController } from "./modules/performance/performance-monitoring-controller";
import { createProjectsModule } from "./modules/projects/module";
import type { DesktopProjectTabs } from "./modules/projects/project-selection-sync";
import { createProjectOpeningModule } from "./modules/projects/setup/module";
import type { ProjectSetupHandoff } from "./modules/projects/setup/project-setup-handoff";
import { createRecentResourcesModule } from "./modules/recent-resources/module";
import { createResourceLinksModule } from "./modules/resource-links/module";
import { createSessionsModule } from "./modules/sessions/module";
import { createDesktopNotificationsModule } from "./modules/settings/desktop-notifications";
import { createSettingsModule } from "./modules/settings/module";
import { createSidenavModule } from "./modules/sidenav/module";
import { createTerminalModule } from "./modules/terminal/module";
import { createUpdatesModule } from "./modules/updates/module";
import { createWorkspacesModule } from "./modules/workspaces/module";
import { getDashboardSelectedProjectId } from "./shared/app/project-context";
import { getCachedDashboardExtensionMetadata } from "./shared/extensions/workbench-extension-contributions";
import { resolveDashboardPersistenceScope } from "./shared/workbench/dashboard-persistence-scope";
import { DASHBOARD_SIDENAV_REGION_SIZE } from "./shared/workbench/dashboard-sidenav";
import { createDashboardHrefOpener } from "./shared/workbench/open-project-page-url";

export { dashboardWorkbenchStorageNamespace } from "@/shared/app/dashboard-workbench-storage-keys";

interface CreateDashboardWorkbenchInput {
  /** Desktop creates hidden workbenches for background tabs. */
  active?: boolean;
  /** The project of a desktop tab. In the browser, the URL or the saved selection decides it. */
  projectId?: string;
  projectTabs?: DesktopProjectTabs;
  setupHandoff?: ProjectSetupHandoff;
  pageLocationBrowser?: WorkbenchPageLocationBrowser;
  performance?: PerformanceMonitoringController;
  storage?: WorkbenchStorageLike;
  layoutDebounceMs?: number;
}

type CreateDashboardModulesInput = {
  storage?: WorkbenchStorageLike;
  initialProjectId?: string;
  openInitialSideChat?: boolean;
  performance?: PerformanceMonitoringController;
  projectTabs?: DesktopProjectTabs;
  projectSelectionPersistence?: DashboardProjectSelectionPersistence;
  setupHandoff?: ProjectSetupHandoff;
};

export const createDashboardModules = (input: CreateDashboardModulesInput & { settings: SettingsRegistry }) => {
  const projectOpening = createProjectOpeningModule({ handoff: input.setupHandoff, storage: input.storage });
  return [
    createSidenavModule(),
    createWorkspacesModule(),
    // Warm catalogs can register synchronously; host settings sections must already have their owner.
    createSettingsModule(),
    createExtensionsModule(),
    createResourceLinksModule(),
    createRecentResourcesModule(),
    createProjectsModule({
      onProjectOpening: projectOpening.open,
      initialProjectId: input.initialProjectId,
      projectSelectionPersistence: input.projectSelectionPersistence,
      projectTabs: input.projectTabs,
    }),
    createHeadersModule(),
    createKeyboardShortcutsModule(),
    createHelpModule(),
    createCommandPaletteModule(),
    createSessionsModule(),
    createNotificationsModule(),
    createPerformanceModule(input.settings, input.performance),
    createDesktopNotificationsModule(),
    createUpdatesModule(),
    createTerminalModule(),
    projectOpening.module,
    createBootstrapModule({
      projectSelectionPersistence: input.projectSelectionPersistence,
      openInitialSideChat: input.openInitialSideChat,
    }),
  ];
};

export const createDashboardWorkbench = (input: CreateDashboardWorkbenchInput = {}) => {
  const storage = resolveDashboardStorage(input.storage);
  const projectSelectionPersistence = createDashboardProjectSelectionPersistence({
    namespace: dashboardWorkbenchStorageNamespace,
    storage,
  });
  const persistence = createLocalStorageWorkbenchPersistence({
    namespace: dashboardWorkbenchStorageNamespace,
    // Desktop tabs keep several workbenches; each keeps its own view state and write generations.
    scope: input.projectTabs ? `project/${input.projectId ?? "selection"}` : undefined,
    storage,
    debounceMs: input.layoutDebounceMs,
  });

  // Migrate on read. Only the workbench that saves a layout should write its new shape.
  const readLayout = persistence.layoutPersistence.getLayout;
  persistence.layoutPersistence.getLayout = (scope) => {
    const layout = readLayout(scope);
    return layout && migrateProjectPanelLayout(migrateLegacyTerminalLayout(layout), scope);
  };
  const savedLayouts = persistence.layoutPersistence.listLayouts?.() ?? [];

  const pageLocationBrowser =
    input.pageLocationBrowser ??
    (typeof window === "undefined" ? undefined : createDashboardPageLocationBrowser(window));
  // In the browser the URL decides the project, so shared links and bookmarks open the project they name.
  const urlProjectId = input.projectTabs
    ? undefined
    : pageLocationBrowser && readPageUrlProjectId(pageLocationBrowser.current().url);
  const openInitialSideChat =
    !urlProjectId && !projectSelectionPersistence.getSelectedProjectId() && savedLayouts.length === 0;
  if (urlProjectId) projectSelectionPersistence.setSelectedProjectId(urlProjectId);
  const extensionLink =
    urlProjectId && pageLocationBrowser ? readExtensionLink(pageLocationBrowser.current().url) : undefined;
  // The dialog has no page of its own, so the project restores its usual page underneath.
  if (extensionLink)
    pageLocationBrowser?.replace({ url: `/projects/${encodeURIComponent(extensionLink.projectId)}`, state: undefined });
  const workbench: ReturnType<typeof createWorkbench> = createWorkbench({
    active: input.active,
    queries: getDashboardScopedQueries(),
    defaultPage: () => {
      const projectId = getDashboardSelectedProjectId(workbench);
      return projectId
        ? (getCachedDashboardExtensionMetadata(projectId)?.composition?.defaultPage ?? undefined)
        : undefined;
    },
    initialSidePanelMode: "closed",
    defaultPanelOpenByRegionId: { secondary: false },
    regionSettings: {
      secondary: { size: WORKBENCH_TERMINAL_PANEL_SIZE },
      sidenav: { size: DASHBOARD_SIDENAV_REGION_SIZE },
    },
    resolvePagePersistenceScope: resolveDashboardPersistenceScope,
    // Prompt Studio links stay in the app, including links to another project.
    openHref: createDashboardHrefOpener(() => workbench),
    ...persistence,
    ...(pageLocationBrowser ? { pageLocationBrowser } : {}),
  });

  try {
    workbench.preferences.registerSchema({
      properties: {
        "dashboard.themePreference": { type: "string", scope: "user" },
        "dashboard.locale": { type: "string", scope: "user" },
      },
    });
    const modules = createDashboardModules({
      storage,
      settings: workbench.settings,
      initialProjectId: input.projectTabs ? input.projectId : urlProjectId,
      openInitialSideChat,
      performance: input.performance,
      projectTabs: input.projectTabs,
      setupHandoff: input.setupHandoff,
      projectSelectionPersistence,
    });
    for (const module of modules) workbench.registerModule(module);
    if (extensionLink) openInitialExtensionLink(workbench, extensionLink);
  } catch (error) {
    void workbench.dispose().catch((cause) => reportWorkbenchError(cause, input.projectId ?? urlProjectId));
    throw error;
  }

  return workbench;
};
