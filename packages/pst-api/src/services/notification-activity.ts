import type { createActivityEventsDBService, notifications } from "pstdio-db";

type NotificationRow = typeof notifications.$inferSelect;

const activitySourceFor = (source: string) => {
  if (source === "dashboard" || source === "command-panel" || source === "cli") return "ui";
  if (source === "event" || source === "automation") return "hook";
  if (source === "agent") return "agent";
  if (source === "schedule") return "system";
  return "api";
};

const actorTypeFor = (value: string | null) => {
  if (value === "user" || value === "agent" || value === "system") return value;
  return "system";
};

export const createNotificationActivity =
  (activity: ReturnType<typeof createActivityEventsDBService>) =>
  async (row: NotificationRow, eventType: string, summary: string) => {
    await activity.create({
      projectId: row.project_id,
      resourceType: "notification",
      resourceId: row.id,
      sourceExtensionId: row.source_extension_id,
      eventType,
      actorType: actorTypeFor(row.actor_type),
      actorId: row.actor_id ?? undefined,
      source: activitySourceFor(row.source),
      summary,
      payloadJson: {
        notificationId: row.id,
        kind: row.kind,
        priority: row.priority,
        dedupeKey: row.dedupe_key,
        target: row.target_json,
      },
    });
  };
