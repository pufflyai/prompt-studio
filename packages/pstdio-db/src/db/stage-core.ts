import { lstatSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { copyLegacyCore } from "pstdio-legacy-import";
import { openSqliteDatabase } from "./connection.sqlite";

// Never open the real home as a SQLite database during conversion. Only a later
// verified cutover can promote this independent staging directory.
export const stageSqliteCore = (
  input: Parameters<typeof copyLegacyCore>[0],
  progress?: Parameters<typeof copyLegacyCore>[2],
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
          return name === ".pstdio-sqlite-home-v1" ? !entry.isDirectory() : !entry.isFile() || entry.nlink !== 1;
        })
      )
        throw new Error("Invalid SQLite staging directory");
      return openSqliteDatabase({ home, experimental: true });
    },
    progress,
  );
