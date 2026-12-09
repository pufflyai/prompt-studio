import { createCollectionSelection } from "@/lib/sync/collection-selection";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { dashboardCommandIds } from "@/shared/app/commands";
import { getDashboardSelectedProjectId, subscribeDashboardSelectedProject } from "@/shared/app/project-context";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import { getNotificationStatusOperations } from "@/shared/notifications/notification-status-operations";
import { getInstallationSettings, notificationsEnabled } from "@/shared/settings/synced-settings";
import {
  dashboardNavigationSections,
  registerDashboardNavigationContribution,
} from "@/shared/workbench/dashboard-navigation-contribution";
import type {
  Disposable,
  TreeNode,
  WorkbenchModuleContext,
  WorkbenchModuleContribution,
} from "@/workbench/public/index";
import { workbenchCommandPaletteMenuPath } from "@/workbench/public/index";
import { NotificationCenterWidget } from "./components/notification-center-widget";
import { countPendingNotifications } from "./data/dashboard-notifications";

export const DASHBOARD_NOTIFICATIONS_KEYBINDING = "Alt+Shift+N";

const createNotificationNode = (ctx: WorkbenchModuleContext): TreeNode => {
  const count = countPendingNotifications(getDashboardSelectedProjectId(ctx));
  return {
    id: "dashboard.notifications.sidenav",
    label: "Notifications",
    icon: "Inbox",
    badge: count > 0 ? { label: String(count), color: "blue" } : undefined,
    target: { kind: "command", commandId: dashboardCommandIds.openNotifications },
  };
};

const registerNotificationSidenav = (ctx: WorkbenchModuleContext) => {
  registerDashboardNavigationContribution(ctx, {
    id: "dashboard.notifications.sidenav-nav",
    modes: ["project"],
    getSections: () =>
      notificationsEnabled() ? [{ ...dashboardNavigationSections.root, nodes: [createNotificationNode(ctx)] }] : [],
  });
};

const refreshSidenavs = (ctx: WorkbenchModuleContext) => {
  if (ctx.views.getView(dashboardWidgetIds.dashboardSidenav))
    ctx.views.refreshView(dashboardWidgetIds.dashboardSidenav);
};

const registerNotificationWidget = (ctx: WorkbenchModuleContext) => {
  const view = ctx.views.registerView({
    id: dashboardWidgetIds.notificationsModal,
    title: "Notifications",
    body: {
      kind: "react",
      render: (input) => <NotificationCenterWidget input={input} />,
    },
  });
  const overlay = ctx.overlays.registerOverlay({
    id: dashboardWidgetIds.notificationsModal,
    viewId: dashboardWidgetIds.notificationsModal,
    config: {
      size: "lg",
      placement: "center",
      scrollBehavior: "inside",
    },
  });
  return [view, overlay];
};

export const createNotificationsModule = () =>
  ({
    id: "dashboard.notifications",
    activate(ctx) {
      registerNotificationSidenav(ctx);
      let registrations: Disposable[] = [];
      const disable = () => {
        for (const panel of ctx.layout.getLayout().regions.overlay.widgets) {
          if (panel.viewId === dashboardWidgetIds.notificationsModal) ctx.overlays.closeOverlay(panel.widgetId);
        }
        for (const registration of [...registrations].reverse()) registration.dispose();
        registrations = [];
      };
      const refresh = () => {
        if (notificationsEnabled() && registrations.length === 0) {
          registrations = [
            ...registerNotificationWidget(ctx),
            ctx.commands.registerCommand(
              {
                id: dashboardCommandIds.openNotifications,
                label: "Open notifications",
                category: "Notifications",
                icon: "Inbox",
              },
              {
                execute: () =>
                  ctx.overlays.openOverlay(dashboardWidgetIds.notificationsModal, { title: "Notifications" }),
              },
            ),
            ctx.keybindings.registerKeybinding({
              action: { kind: "command", commandId: dashboardCommandIds.openNotifications },
              keybinding: DASHBOARD_NOTIFICATIONS_KEYBINDING,
              label: "Open notifications",
              when: "!inputFocus",
            }),
            ctx.layout.registerMenuItem(workbenchCommandPaletteMenuPath, {
              commandId: dashboardCommandIds.openNotifications,
              order: 32,
            }),
          ];
        } else if (!notificationsEnabled()) {
          disable();
        }
        refreshSidenavs(ctx);
      };
      let previousEnabled = notificationsEnabled();
      const unsubscribe = getInstallationSettings().subscribe(() => {
        const enabled = notificationsEnabled();
        if (enabled === previousEnabled) return;
        previousEnabled = enabled;
        refresh();
      });
      const statuses = getNotificationStatusOperations();
      const statusPatches = () => statuses.readPatches(getDashboardSelectedProjectId(ctx));
      let lastPatches = statusPatches();
      const stopStatusPreviews = statuses.subscribe(() => {
        const patches = statusPatches();
        if (patches === lastPatches) return;
        lastPatches = patches;
        if (registrations.length) refreshSidenavs(ctx);
      });
      let stopNotifications = () => {};
      const observeNotifications = () => {
        stopNotifications();
        const projectId = getDashboardSelectedProjectId(ctx);
        stopNotifications = createCollectionSelection(getRuntimeCollections(), {
          tables: projectId ? ["notifications"] : [],
          projectId,
          fields: ["status"],
        }).subscribe(() => refreshSidenavs(ctx));
      };
      const unsubscribeProject = subscribeDashboardSelectedProject(ctx, () => {
        observeNotifications();
        refreshSidenavs(ctx);
      });
      observeNotifications();
      refresh();
      return [
        { dispose: unsubscribe },
        { dispose: unsubscribeProject },
        { dispose: stopStatusPreviews },
        { dispose: () => stopNotifications() },
        { dispose: disable },
      ];
    },
  }) satisfies WorkbenchModuleContribution;
