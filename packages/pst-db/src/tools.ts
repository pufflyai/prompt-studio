// Offline tools and generated fixtures only. Keep the legacy engine out of the application graph.
export { createDb as createLegacyDb } from "./db/open-database";
export * from "./db/preference-upgrade.fixture";
export { retry as retryPendingEdit, seed as seedClosedHome } from "./db/sqlite/closed-switch.fixture";
export { migrateBackup } from "./db/sqlite/migrate-backup";
export { restoreLegacy } from "./db/sqlite/restore-legacy";
export type { InstalledRelease } from "./db/sqlite/verify-references";
export { createRelay } from "./services/extension-storage/record-stream-relay.fixture";
