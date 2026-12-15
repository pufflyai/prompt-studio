import { expect, test } from "bun:test";
import { createDashboardWebviewNotificationsAdapter } from "./webview-service-adapters";

test("webview errors are returned to the originating view", () => {
  const errors: unknown[] = [];
  const notices: unknown[] = [];
  const adapter = createDashboardWebviewNotificationsAdapter({
    extensionId: "notes",
    showNotice: (notice) => notices.push(notice),
    showError: (error) => errors.push(error),
  });
  adapter.show!({ type: "error", title: "Save failed", message: "Read-only file" });
  expect(errors).toEqual([{ title: "Save failed", description: "Read-only file" }]);
  adapter.show!({ type: "success", title: "Saved", message: "Saved in this view" });
  expect(notices).toEqual([{ type: "success", title: "Saved", description: "Saved in this view" }]);
});
