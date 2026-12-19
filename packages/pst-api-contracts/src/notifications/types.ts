import type { CommandSource } from "../extension-kernel/types/commands";
import type { JsonObject } from "../extension-kernel/types/json";
import type { NavigationTarget } from "../extension-kernel/types/navigation-target";
import type { ResourceRef } from "../extension-kernel/types/resources";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationKind = "needs_review" | "ready_to_merge" | "blocked" | "approval_required" | "failed" | "info";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationStatus = "open" | "read" | "snoozed" | "done" | "dismissed" | "expired";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationFinalStatus = "done" | "dismissed";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type SetNotificationStatusInput =
  | { status: "read" | NotificationFinalStatus; snoozedUntil?: never }
  | { status: "snoozed"; snoozedUntil: string };

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationPriority = "low" | "normal" | "high" | "urgent";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationActorType = "user" | "agent" | "system";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationOrigin = "core" | "extension" | "agent";

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export type NotificationAction =
  | {
      id: string;
      label: string;
      kind: "navigate";
      target: NavigationTarget;
      primary?: boolean;
    }
  | {
      id: string;
      label: string;
      kind: "command";
      command: string;
      params?: JsonObject;
      primary?: boolean;
      destructive?: boolean;
    }
  | {
      id: string;
      label: string;
      kind: "url";
      href: string;
      primary?: boolean;
    };

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export interface Notification {
  id: string;
  projectId: string;
  title: string;
  body?: string | null;
  kind: NotificationKind;
  status: NotificationStatus;
  priority: NotificationPriority;
  source: CommandSource;
  origin: NotificationOrigin;
  sourceExtensionId?: string | null;
  actorType?: NotificationActorType | null;
  actorId?: string | null;
  target?: ResourceRef | null;
  related: ResourceRef[];
  actions: NotificationAction[];
  dedupeKey?: string | null;
  metadata?: JsonObject | null;
  createdAt: string;
  updatedAt: string;
  readAt?: string | null;
  resolvedAt?: string | null;
  snoozedUntil?: string | null;
  expiresAt?: string | null;
}

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export interface CreateNotificationInput {
  projectId: string;
  title: string;
  body?: string;
  kind: NotificationKind;
  priority?: NotificationPriority;
  target?: ResourceRef;
  related?: ResourceRef[];
  actions?: NotificationAction[];
  dedupeKey?: string;
  expiresAt?: string;
  snoozedUntil?: string;
  metadata?: JsonObject;
}

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export interface UpdateNotificationInput {
  priority?: NotificationPriority;
  /** @deprecated Use notifications.setStatus with status and snoozedUntil. */
  snoozedUntil?: string | null;
  metadata?: JsonObject;
}

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export interface ListNotificationsQuery {
  status?: NotificationStatus | NotificationStatus[];
  priority?: NotificationPriority | NotificationPriority[];
  sourceExtensionId?: string;
  resourceType?: string;
  resourceId?: string;
  cursor?: string;
  limit?: number;
}

/** @deprecated The inbox retires in API 0.7. Use resource Activity for durable feedback. */
export interface ListNotificationsResponse {
  items: Notification[];
  nextCursor?: string | null;
}
