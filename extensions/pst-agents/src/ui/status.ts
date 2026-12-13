import { l10n } from "@pstdio/sdk/extensions";
import type { Translate } from "./shared";

const labels = {
  starting: l10n("activity.status.starting", "Starting"),
  queued: l10n("activity.status.queued", "Queued"),
  running: l10n("agents.typing", "{{name}} is typing"),
  waiting: l10n("activity.status.waiting", "Waiting for input"),
  completed: l10n("activity.status.completed", "Completed"),
  failed: l10n("activity.status.failed", "Failed"),
  stopped: l10n("activity.status.stopped", "Stopped"),
  attention: l10n("activity.status.attention", "Needs attention"),
};
const states: Record<string, keyof typeof labels> = {
  accepted: "starting",
  submitting: "starting",
  submitted: "starting",
  queued: "queued",
  running: "running",
  in_progress: "running",
  "awaiting-input": "waiting",
  awaiting_input: "waiting",
  completed: "completed",
  failed: "failed",
  refused: "failed",
  cancelled: "stopped",
  abandoned: "stopped",
};
export const isTyping = (status: string) => states[status] === "running";

export const activityStatus = (status: string, t: Translate, name: string) => {
  const label = labels[states[status] ?? "attention"];
  return t(label.$l10n, label.default, { name });
};
