import { join } from "node:path";
import { app, Notification } from "electron";
import type { NotificationOptions } from "./ipc";

export const nativeNotificationOptions = (runtime: NotificationOptions["runtime"]): NotificationOptions => ({
  runtime,
  Native: Notification,
  path: join(app.getPath("userData"), "desktop-notifications.json"),
});
