export { acquirePgliteLock } from "./db/pglite-lock";
export * from "./db/preference-upgrade.fixture";
export { createRelay } from "./services/extension-storage/record-stream-relay.fixture";
export { stagePrivateIndex } from "./sqlite/private-history";
export { copyClosedHome, restoreBackup, verifyBackup } from "./sqlite/upgrade/backup";
