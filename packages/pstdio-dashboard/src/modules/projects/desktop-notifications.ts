import type { DesktopNotificationBridge, DesktopSignal } from "pstdio-api-contracts/desktop-notifications";
import i18n from "@/i18n/config";
import { getApiClient } from "@/lib/api";
import { getCollection, getRuntimeCollections } from "@/lib/sync/collections";
import { desktopSources, subscribeDesktopSignals } from "@/lib/sync/desktop-signals";
import { openSessionsPage } from "@/shared/workbench/page-navigation";
import { toWorkbenchNavigationTarget } from "@/workbench/public/extensions";
import type { ResourceRef, WorkbenchCore } from "@/workbench/public/index";
import { findDashboardProjectRow } from "./data/project-data";
import type { DesktopProjectTabsController } from "./desktop-project-tabs-controller";

const resourceFor = (signal: DesktopSignal) =>
  signal.kind === "extension"
    ? { ...signal.target, extensionId: signal.extensionId, projectId: signal.projectId }
    : { type: "session", id: signal.sessionId, extensionId: "pstdio", projectId: signal.projectId };

export const targetVisible = (workbench: WorkbenchCore, signal: DesktopSignal) => {
  const { regions } = workbench.layout.getLayout();
  const target = resourceFor(signal);
  const matches = (ref?: ResourceRef) =>
    ref?.type === target.type &&
    ref.id === target.id &&
    (!ref.extensionId || ref.extensionId === target.extensionId) &&
    (!ref.projectId || ref.projectId === target.projectId);
  if (regions.overlay.visible && regions.overlay.widgets.length) return false;
  if (regions.main.visible && matches(workbench.pages.store.getState().location?.resource)) return true;
  return Object.values(regions).some(
    (region) =>
      region.visible &&
      region.widgets.some((widget) => widget.widgetId === region.activeWidgetId && matches(widget.resource)),
  );
};

const eligible = (tabs: DesktopProjectTabsController, signal: DesktopSignal) => {
  if (!tabs.getProjectIds().includes(signal.projectId) || !findDashboardProjectRow(signal.projectId)) return false;
  if (signal.kind === "extension") return desktopSources(signal.projectId).get(signal.sourceId) === signal.extensionId;
  const session = getCollection("sessions").get(signal.sessionId);
  return session?.project_id === signal.projectId && !session.archived;
};

const resolveDestination = async (signal: DesktopSignal) => {
  const ref = resourceFor(signal);
  if (signal.kind !== "extension") {
    const session = await getApiClient().sessions.get(signal.sessionId);
    if (session.id !== signal.sessionId || session.project_id !== signal.projectId || session.archived) return;
    return (workbench: WorkbenchCore) => {
      openSessionsPage(workbench, ref);
    };
  }
  const [opening] = await getApiClient().projects.resolveResourceOpenings(signal.projectId, [ref]);
  const target = opening?.target;
  if (!target || (target.kind !== "page" && target.kind !== "panel")) return;
  const resource = target.resource;
  if (
    resource?.id !== ref.id ||
    resource.type !== ref.type ||
    resource.projectId !== ref.projectId ||
    resource.extensionId !== ref.extensionId
  )
    return;
  return async (workbench: WorkbenchCore) => {
    await workbench.navigation.openTarget(toWorkbenchNavigationTarget(target));
  };
};

export const connectDesktopNotifications = (tabs: DesktopProjectTabsController, bridge: DesktopNotificationBridge) => {
  const pending = new Map<string, DesktopSignal>();
  const submit = (signal: DesktopSignal) => {
    const active = tabs.getState().active;
    const visible =
      !document.hidden &&
      active?.projectId === signal.projectId &&
      !!active.workbench &&
      targetVisible(active.workbench, signal);
    void bridge.submit(signal, visible).catch(() => undefined);
  };
  const stop = subscribeDesktopSignals(getRuntimeCollections(), (signal) => {
    if (!signal) return pending.clear();
    if (!eligible(tabs, signal)) return;
    if ("phase" in signal) {
      if (signal.phase === "confirm" && !pending.delete(signal.id)) return;
      if (signal.phase === "start") {
        pending.set(signal.id, signal);
        setTimeout(() => pending.delete(signal.id), 15000);
      }
    }
    submit(signal);
  });
  const refresh = () => {
    for (const signal of pending.values()) {
      if (!eligible(tabs, signal)) pending.delete(signal.id);
      else submit(signal);
    }
  };
  const watch = () => {
    const active = tabs.getActiveWorkbench();
    const layout = active?.layout.store.subscribe(refresh);
    const pages = active?.pages.store.subscribe(refresh);
    return () => {
      layout?.();
      pages?.();
    };
  };
  let release = watch();
  const unsubscribe = tabs.subscribeState(() => {
    release();
    release = watch();
    refresh();
  });
  window.addEventListener("focus", refresh);
  document.addEventListener("visibilitychange", refresh);
  const open = async (signal: DesktopSignal, token: string) => {
    const available = () => eligible(tabs, signal);
    const navigate = available() && (await resolveDestination(signal));
    if (!navigate || !available() || !(await bridge.activate(token)) || !available()) throw new Error("Unavailable");
    tabs.select(signal.projectId);
    const active = tabs.getState().active;
    if (active?.projectId !== signal.projectId || !active.workbench) throw new Error("Unavailable");
    await navigate(active.workbench);
  };
  const off = bridge.onOpen((signal, token) => {
    void open(signal, token).catch(() =>
      tabs.getActiveWorkbench()?.notifications.show({
        id: "desktop.alert.unavailable",
        level: "error",
        title: i18n.t("desktopAlerts.unavailable", { ns: "settings" }),
      }),
    );
  });
  return () => {
    stop();
    off();
    release();
    unsubscribe();
    pending.clear();
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
};
