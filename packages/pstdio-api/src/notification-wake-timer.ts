import { withRuntimeOperationOrigin } from "pstdio-diagnostics";
import { apiLogger } from "./lib/logger";
import type { createNotificationService } from "./services/notification-service";
export const startNotificationWakeTimer = (notificationService: ReturnType<typeof createNotificationService>) => {
  const timer = setInterval(() => {
    withRuntimeOperationOrigin({ kind: "background", name: "notifications.wake-due-snoozed" }, () =>
      notificationService.wakeDueSnoozed(),
    ).catch((err) =>
      apiLogger.error({ err, event: "notifications.snooze_wakeup.error" }, "Failed to wake notifications"),
    );
  }, 30_000);
  timer.unref?.();
  return timer;
};
