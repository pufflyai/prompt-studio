import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { copyLegacyCore, type LegacyPreferenceSource, type LegacyRecordSource } from "pstdio-legacy-import";
import { sqliteMarkerName } from "../provider";
import { stageUpgradeNotifications } from "./../sqlite-services/upgrade-notifications";
import { openSqliteDatabase } from "./connection.sqlite";
import { stageOwnership } from "./stage-ownership";

// Never open the real home as a SQLite database during conversion. Only a later
// verified cutover can promote this independent staging directory.
export const stageSqliteCore = (
  input: Parameters<typeof copyLegacyCore>[0],
  progress?: Parameters<typeof copyLegacyCore>[2],
  stageSpaces?: (
    target: ReturnType<typeof openSqliteDatabase>,
    source: LegacyPreferenceSource,
    records: LegacyRecordSource,
  ) => Promise<void>,
  afterVerification?: (target: ReturnType<typeof openSqliteDatabase>) => void,
  publish?: Parameters<typeof copyLegacyCore>[3],
) =>
  copyLegacyCore(
    input,
    () => {
      const home = join(input.home, "upgrade", "staged");
      mkdirSync(home, { recursive: true, mode: 0o700 });
      if (
        !lstatSync(home).isDirectory() ||
        readdirSync(home).some((name) => {
          const entry = lstatSync(join(home, name));
          return name === sqliteMarkerName || name === "records"
            ? !entry.isDirectory()
            : !entry.isFile() || entry.nlink !== 1;
        })
      )
        throw new Error("Invalid SQLite staging directory");
      const target = openSqliteDatabase({ home, experimental: true });
      return {
        ...target,
        afterVerification: (history) => {
          stageUpgradeNotifications(target.db, history.interrupted);
          afterVerification?.(target);
        },
        async stageSpaces(source: LegacyPreferenceSource, records: LegacyRecordSource) {
          await stageOwnership(target, records);
          await stageSpaces?.(target, source, records);
        },
      };
    },
    progress,
    publish,
  );
