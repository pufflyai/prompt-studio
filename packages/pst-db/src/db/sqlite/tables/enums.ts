export const sessionStatusEnum = [
  "in_progress",
  "awaiting_input",
  "queued",
  "completed",
  "failed",
  "cancelled",
  "disconnected",
] as const;

export const activityActorTypeEnum = ["user", "agent", "system"] as const;
export const activitySourceEnum = ["ui", "api", "hook", "system", "agent"] as const;

export const extensionSourceKindEnum = ["local_path", "git", "registry"] as const;

export const extensionLoadStatusEnum = ["pending", "loaded", "error", "missing", "disabled"] as const;
