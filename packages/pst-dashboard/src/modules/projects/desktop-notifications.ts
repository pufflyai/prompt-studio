import type { DesktopNotificationBridge, DesktopSignal } from "pstdio-api-contracts";
import i18n from "@/i18n/config";
import { getApiClient } from "@/lib/api";
import { getCollection, getRuntimeCollections } from "@/lib/sync/collections";
import { desktopSources, subscribeDesktopSignals } from "@/lib/sync/desktop-signals";
import {
  getDashboardExtensionsReadyProjectId,
  subscribeDashboardExtensionsReadyProject,
} from "@/shared/extensions/extension-readiness";
import { openSessionsPage } from "@/shared/workbench/page-navigation";
import { revealLatestReply, toWorkbenchNavigationTarget } from "@/workbench/public/extensions";
import { type ResourceRef, submittedLabel, type WorkbenchCore } from "@/workbench/public/index";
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
  const fullscreen = workbench.fullscreen.store.getState();
  return Object.entries(regions).some(
    ([id, region]) =>
      (!fullscreen.active || id === "main" || (id === "side" && fullscreen.sideOpen)) &&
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

// A restored tab can still be waiting for its page contributions and initial route.
const waitForProject = (tabs: DesktopProjectTabsController, workbench: WorkbenchCore, projectId: string) =>
  new Promise<void>((resolve, reject) => {
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      off();
      stop();
      if (ready) resolve();
      else reject(new Error("Project is not available"));
    };
    const check = () => {
      if (tabs.getActiveWorkbench() !== workbench) return finish(false);
      if (getDashboardExtensionsReadyProjectId(workbench) === projectId) finish(true);
    };
    const timer = setTimeout(() => finish(false), 30000);
    const off = subscribeDashboardExtensionsReadyProject(workbench, check);
    const stop = tabs.subscribeState(check);
    check();
  });

const resolveDestination = async (signal: DesktopSignal) => {
  const ref = resourceFor(signal);
  if (signal.kind !== "extension") {
    const session = await getApiClient().sessions.get(signal.sessionId);
    if (session.id !== signal.sessionId || session.project_id !== signal.projectId || session.archived) return;
    return (workbench: WorkbenchCore) => {
      if (!targetVisible(workbench, signal)) openSessionsPage(workbench, ref);
      revealLatestReply(workbench, signal.sessionId);
    };
  }
  const [opening] = await getApiClient().projects.resolveResourceOpenings(signal.projectId, [ref], {
    desktopSourceId: signal.sourceId,
  });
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

const verifiedNames = (signal: DesktopSignal) => {
  if (signal.kind === "extension" || ("phase" in signal && signal.phase === "start")) return signal;
  const session = submittedLabel("session", signal.sessionId, getCollection("sessions").get(signal.sessionId)?.title);
  const project = submittedLabel("project", signal.projectId, getCollection("projects").get(signal.projectId)?.name);
  if (session && project) return { ...signal, names: { session, project } };
  return signal;
};

export const connectDesktopNotifications = (tabs: DesktopProjectTabsController, bridge: DesktopNotificationBridge) => {
  const pending = new Map<string, DesktopSignal>();
  const submit = (signal: DesktopSignal) => {
    const visible = () => {
      if (!eligible(tabs, signal)) return undefined;
      const active = tabs.getState().active;
      return (
        !document.hidden &&
        active?.projectId === signal.projectId &&
        !!active.workbench &&
        targetVisible(active.workbench, signal)
      );
    };
    void bridge.submit(verifiedNames(signal), visible).catch(() => undefined);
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
    const fullscreen = active?.fullscreen.store.subscribe(refresh);
    return () => {
      layout?.();
      pages?.();
      fullscreen?.();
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
    await waitForProject(tabs, active.workbench, signal.projectId);
    if (!available() || tabs.getActiveWorkbench() !== active.workbench) return;
    await navigate(active.workbench);
  };
  const unavailable = () =>
    tabs.getActiveWorkbench()?.notifications.show({
      id: "desktop.alert.unavailable",
      level: "error",
      title: i18n.t("desktopAlerts.unavailable", { ns: "settings" }),
    });
  const stopUnavailable = bridge.onUnavailable?.(unavailable);
  const off = bridge.onOpen((signal, token) => {
    void open(signal, token).catch(unavailable);
  });
  return () => {
    stopUnavailable?.();
    stop();
    off();
    release();
    unsubscribe();
    pending.clear();
    window.removeEventListener("focus", refresh);
    document.removeEventListener("visibilitychange", refresh);
  };
};
