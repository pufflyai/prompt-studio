import { settingsSchema, type UpdateSettingsInput } from "pstdio-api-contracts";
import type { createSettingsDBService } from "pstdio-db";

import type { EventBus } from "../features/sync/event-bus";

export type SettingsServiceDeps = {
  eventBus: EventBus;
  settingsDb: ReturnType<typeof createSettingsDBService>;
  onCapacityAvailable?: () => Promise<void>;
};

export const createSettingsService = (deps: SettingsServiceDeps) => {
  const get = async () => {
    const settings = await deps.settingsDb.get();
    return settingsSchema.parse(settings);
  };

  const update = async (input: UpdateSettingsInput) => {
    const settings = await deps.settingsDb.update(input);
    deps.eventBus.emit("settings", "set", settings);
    if ("max_concurrent_sessions" in input) await deps.onCapacityAvailable?.();
    return settingsSchema.parse(settings);
  };

  return { get, update };
};
