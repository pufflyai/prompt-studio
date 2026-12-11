import { text } from "drizzle-orm/sqlite-core";

export const sessionStatusEnum = (name: string) =>
  text(name, { enum: ["in_progress", "awaiting_input", "queued", "completed", "failed", "cancelled", "disconnected"] });
export const extensionSourceKindEnum = (name: string) => text(name, { enum: ["local_path", "git", "registry"] });
export const extensionLoadStatusEnum = (name: string) =>
  text(name, { enum: ["pending", "loaded", "error", "missing", "disabled"] });
