import type { ExtensionSession } from "./types/sessions";

type DisplayStatus = ExtensionSession["status"] | "pending";

const icons: Record<DisplayStatus, string> = {
  pending: "circle-dashed",
  in_progress: "loader-circle",
  completed: "circle-check",
  failed: "circle-alert",
  cancelled: "circle-stop",
  disconnected: "circle-pause",
  queued: "clock-alert",
  awaiting_input: "circle-dot",
};
const colors: Record<DisplayStatus, string> = {
  pending: "fg.muted",
  in_progress: "fg.info",
  queued: "fg.info",
  completed: "fg.success",
  failed: "fg.error",
  cancelled: "fg.warning",
  disconnected: "fg.warning",
  awaiting_input: "fg.warning",
};
/**
 * Shared session status for links, tabs and resource lists. A new session has no completed request yet.
 * `iconLabel` is the icon's accessible name and tooltip, so it uses plain words instead of the raw status.
 */
export const sessionStatusPresentation = (
  session: Pick<ExtensionSession, "status" | "lastRequestStarted" | "lastRequestEnded">,
) => {
  const status =
    session.status === "completed" && session.lastRequestStarted === null && session.lastRequestEnded === null
      ? "pending"
      : session.status;
  return {
    icon: icons[status],
    iconColor: colors[status],
    iconLabel: `Session status: ${status.replaceAll("_", " ")}`,
  };
};
