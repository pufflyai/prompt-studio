import type { ExtensionWebviewNotificationsAdapter } from "@/workbench/public/extensions";

export const createDashboardWebviewNotices = (input: {
  showNotice: (notice: { type?: "info" | "success" | "warning"; title?: string; description?: string }) => void;
  showError: (notice: { title?: string; description?: string }) => void;
}) => {
  return {
    show: (notice) => {
      if (notice.type === "error") {
        input.showError({ title: notice.title ?? "Extension action failed", description: notice.message });
        return;
      }
      input.showNotice({ type: notice.type, title: notice.title, description: notice.message });
    },
  } satisfies ExtensionWebviewNotificationsAdapter;
};
