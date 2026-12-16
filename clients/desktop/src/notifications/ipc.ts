import { readFileSync, renameSync, writeFileSync } from "node:fs";
import type { IpcMain, IpcMainInvokeEvent, Notification, WebContents } from "electron";
import {
  type DesktopSignal,
  desktopSignalSchema,
  initialNotificationSettings,
  type NotificationSettings,
  notificationSettingsSchema,
} from "pstdio-api-contracts";
import { DESKTOP_CHANNELS as channels, type DesktopProjectTabsState } from "../desktop-api";
import { focusPrimaryWindow } from "../security/apply-window-security";
import type { DesktopWindowController } from "../windows/window-controller";
import { type AlertRuntime, authenticatedSignal } from "./authenticate";
import { createNotificationPolicy, mergeNotificationSettings } from "./policy";

export interface NotificationOptions {
  runtime: () => AlertRuntime | undefined;
  Native: typeof Notification;
  path: string;
}

interface Options extends NotificationOptions {
  ipcMain: IpcMain;
  controller: (event: IpcMainInvokeEvent) => DesktopWindowController;
  windows: () => DesktopWindowController[];
  getProjectTabs: (controller: DesktopWindowController) => DesktopProjectTabsState | Promise<DesktopProjectTabsState>;
}

export const loadSettings = (path: string): NotificationSettings => {
  try {
    return notificationSettingsSchema.parse(JSON.parse(readFileSync(path, "utf8")));
  } catch (error) {
    // Only a new profile gets defaults. Never override a potentially muted device on a read error.
    const defaults = initialNotificationSettings();
    return (error as NodeJS.ErrnoException).code === "ENOENT" ? defaults : { ...defaults, mode: "never" };
  }
};

const copy = (signal?: DesktopSignal) => {
  if (!signal) return { title: "Test notification", body: "Prompt Studio desktop notifications are on." };
  if (signal.kind === "extension") return { title: `${signal.extensionId} · ${signal.title}`, body: signal.body };
  const titles = {
    question: "needs your input",
    approval: "needs approval",
    failure: "ran into a problem",
    success: "finished",
  };
  return {
    title: `${signal.agent ?? "Agent"} ${titles[signal.kind]}`,
    body: signal.names
      ? `${signal.names.session} · ${signal.names.project}`
      : "Open the conversation in Prompt Studio.",
  };
};

export const registerNotificationIpc = (options: Options) => {
  const { Native, ipcMain, path, windows, controller } = options;
  let settings = loadSettings(path);
  let blocked = false;
  const allow = createNotificationPolicy();
  const targets = new Map<
    string,
    {
      sender: WebContents;
      signal: DesktopSignal;
      alert: Notification;
      clicked: boolean;
      timer: ReturnType<typeof setTimeout>;
    }
  >();
  const forget = (key: string) => {
    clearTimeout(targets.get(key)?.timer);
    targets.delete(key);
  };
  const changed = () => {
    for (const window of windows())
      for (const wc of window.webContents()) {
        if (!wc.isDestroyed() && wc !== window.window.webContents) wc.send(channels.notificationChange);
      }
  };
  const failure = () => {
    blocked = true;
    changed();
  };
  const forwardClick = async (key: string) => {
    const target = targets.get(key);
    if (!target) return;
    target.clicked = true;
    const ordered = windows()
      .filter((w) => !w.window.isDestroyed())
      .sort((a, b) => Number(b.window.isFocused()) - Number(a.window.isFocused()));
    for (const window of ordered) {
      if (!(await contains(window, target.signal.projectId)) || window.window.isDestroyed()) continue;
      const sender = window.webContents().find((c) => c !== window.window.webContents && !c.isDestroyed());
      if (!sender || targets.get(key) !== target) continue;
      target.sender = sender;
      sender.send(channels.notificationOpen, target.signal, key);
      return;
    }
    forget(key);
    for (const window of ordered) {
      const sender = window.webContents().find((c) => c !== window.window.webContents && !c.isDestroyed());
      if (sender) return sender.send(channels.notificationUnavailable);
    }
  };
  const show = (sender: WebContents, signal?: DesktopSignal) => {
    if (settings.mode === "never" || !Native.isSupported() || sender.isDestroyed()) return;
    const key = crypto.randomUUID();
    try {
      const alert = new Native({ ...copy(signal), silent: !settings.sound });
      alert.once("failed", () => {
        forget(key);
        failure();
      });
      alert.once("show", () => {
        if (!blocked) return;
        blocked = false;
        changed();
      });
      if (signal) {
        if (targets.size >= 128) forget(targets.keys().next().value!);
        const timer = setTimeout(() => forget(key), 86400000);
        timer.unref();
        targets.set(key, { sender, signal, alert, timer, clicked: false });
        alert.once("click", () => {
          void forwardClick(key).catch(() => forget(key));
        });
        alert.once("close", (event) => {
          if (!targets.get(key)?.clicked && event?.reason !== "timedOut") forget(key);
        });
      }
      alert.show();
    } catch {
      forget(key);
      failure();
    }
  };
  const contains = async (window: DesktopWindowController, id: string) =>
    (await options.getProjectTabs(window)).projectIds.includes(id);
  ipcMain.handle(channels.notificationRead, (event) => {
    controller(event);
    return { settings, supported: Native.isSupported(), blocked };
  });
  ipcMain.handle(channels.notificationSave, (event, value, previous) => {
    controller(event);
    const before = notificationSettingsSchema.parse(previous);
    const next = notificationSettingsSchema.parse(
      mergeNotificationSettings(settings, before, notificationSettingsSchema.parse(value)),
    );
    writeFileSync(`${path}.tmp`, JSON.stringify(next), { mode: 0o600 });
    renameSync(`${path}.tmp`, path);
    settings = next;
    allow.cancelPending(next);
    for (const [key, { signal, alert }] of targets) {
      if (
        next.mode === "never" ||
        (signal.kind === "extension" ? !next.extensions.includes(signal.sourceId) : !next[signal.kind])
      ) {
        forget(key);
        alert.close();
      }
    }
    changed();
  });
  ipcMain.handle(channels.notificationTest, (event) => {
    controller(event);
    show(event.sender);
  });
  // Ask the same sandbox for visibility only after any slow host and tab reads.
  const decisions = new Map<
    string,
    { sender: WebContents; signal: DesktopSignal; expires: number; owners: Set<DesktopWindowController> }
  >();
  ipcMain.handle(channels.notificationSubmit, async (event, value) => {
    const window = controller(event);
    if (settings.mode === "never") return;
    const runtime = options.runtime();
    if (!runtime) return;
    const signal = await authenticatedSignal(desktopSignalSchema.parse(value), runtime);
    if (!signal || options.runtime()?.token !== runtime.token || !(await contains(window, signal.projectId))) return;
    const owners = new Set<DesktopWindowController>([window]);
    await Promise.all(
      windows().map(async (other) => {
        if (other !== window && (await contains(other, signal.projectId))) owners.add(other);
      }),
    );
    const key = crypto.randomUUID();
    if (decisions.size >= 128) decisions.delete(decisions.keys().next().value!);
    decisions.set(key, { sender: event.sender, signal, expires: Date.now() + 2000, owners });
    return key;
  });
  ipcMain.handle(channels.notificationDecision, (event, key, visible) => {
    const window = controller(event);
    const decision = decisions.get(key);
    if (!decision || decision.sender !== event.sender) return;
    decisions.delete(key);
    if (typeof visible !== "boolean" || Date.now() > decision.expires) return;
    const { signal, owners } = decision;
    const focused = windows().find((w) => !w.window.isDestroyed() && w.window.isFocused() && !w.window.isMinimized());
    // Where two windows have the same project open, trust only the focused view.
    if (focused && focused !== window && owners.has(focused)) return;
    if (allow(signal, settings, { focused: !!focused, visible: focused === window && visible }))
      show(event.sender, signal);
  });
  ipcMain.handle(channels.notificationActivate, async (event, key) => {
    const window = controller(event);
    const target = targets.get(key);
    if (!target?.clicked || target.sender !== event.sender) return false;
    forget(key);
    if (!(await contains(window, target.signal.projectId)) || window.window.isDestroyed()) return false;
    focusPrimaryWindow(window.window);
    return true;
  });
};
