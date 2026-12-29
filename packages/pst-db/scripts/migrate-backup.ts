import { migrateBackup } from "../src/db/sqlite/migrate-backup";

const [direction, backup, destination, ...extra] = process.argv.slice(2);
if ((direction !== "upgrade" && direction !== "rollback") || !backup || !destination || extra.length)
  throw Error("Usage: bun scripts/migrate-backup.ts <upgrade|rollback> <closed-home-backup> <new-output-directory>");
console.log(await migrateBackup(direction, backup, destination));
