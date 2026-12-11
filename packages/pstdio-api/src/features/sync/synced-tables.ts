export const PHYSICAL_SYNCED_TABLES = [
  "board_views",
  "projects",
  "installed_extension_sources",
  "notifications",
  "sessions",
  "workspaces",
  "files",
] as const;
export const SYNCED_TABLES = [
  ...PHYSICAL_SYNCED_TABLES,
  "settings",
  "board_default_views",
  "workspace_sessions",
  "extension_instances",
] as const;

export type PhysicalSyncedTable = (typeof PHYSICAL_SYNCED_TABLES)[number];
export type SyncDelete = { table: (typeof SYNCED_TABLES)[number]; id: string };
export interface SyncState {
  getFullState(): Promise<Record<string, unknown[]>>;
  cascadeDeletes(table: PhysicalSyncedTable, id: string): Promise<SyncDelete[]>;
}
