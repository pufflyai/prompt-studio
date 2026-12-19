import type { NotificationRegistry } from "./notification-registry";

export const workbenchReadNoticeDelayMs = 5_000;

/** One notice per observed load, with no reminder after dismissal until its state changes. */
export const createWorkbenchReadNotice = (notifications: NotificationRegistry, title: string) => {
  let state: "pending" | "failed" | "ready" = "ready";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let id: string | undefined;
  const update = (next: typeof state) => {
    if (state === next) return;
    state = next;
    clearTimeout(timer);
    if (id) notifications.dismiss(id);
    id = undefined;

    if (next === "failed") {
      id = notifications.show({ level: "error", title: `Couldn’t load ${title}` }).id;
    } else if (next === "pending") {
      timer = setTimeout(() => {
        id = notifications.show({
          level: "warning",
          title: `Waiting for ${title}`,
          message: "This is taking longer than expected.",
        }).id;
      }, workbenchReadNoticeDelayMs);
    }
  };
  return { update, clear: () => update("ready") };
};
