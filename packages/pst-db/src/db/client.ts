import type { client } from "./sqlite/driver";
export type DbClient = ReturnType<typeof client>["db"];

export type DbOpenPhase =
  | "database_retiring"
  | "database_retired"
  | "database_cleaning"
  | "database_compacting"
  | "database_locked"
  | "database_engine_loaded"
  | "database_image_restored"
  | "database_released_upgrade"
  | "database_opened"
  | "database_migrated"
  | "database_index_nodes";
