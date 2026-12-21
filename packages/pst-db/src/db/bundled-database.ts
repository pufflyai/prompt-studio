import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { bundledSchemaVersion } from "pstdio-legacy-import";
import journal from "../../drizzle/meta/_journal.json" with { type: "file" };
import { isExperimentalSqliteEnabled } from "../provider";
import { sqliteMarkerName } from "./sqlite-home";

// Report the bundled migration for the selected home without opening a database.
// An existing home takes precedence over the environment of the diagnostics command.
export const bundledDatabase = (home: string) => {
  const sqlite = existsSync(join(home, sqliteMarkerName));
  const legacy = existsSync(join(home, "pstdio.db"));
  if (sqlite && legacy) return { databaseEngine: "mixed", databaseSchemaVersion: null } as const;
  if (sqlite || (!legacy && isExperimentalSqliteEnabled())) {
    const version: string = JSON.parse(readFileSync(String(journal), "utf8")).entries.at(-1).tag;
    return { databaseEngine: "sqlite", databaseSchemaVersion: version } as const;
  }
  return { databaseEngine: "pglite", databaseSchemaVersion: bundledSchemaVersion() } as const;
};
