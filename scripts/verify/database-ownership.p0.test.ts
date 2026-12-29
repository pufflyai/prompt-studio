import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

// The core database must not own extension data. Only the deprecated anchor bridge may name its old owners.
const LEGACY_FILES = new Set(["pst-db/src/services/legacy-resource-links.ts"]);

// First-party extension ids: `pstdio.pstdio-<name>` and `pstdio.harness-<name>`.
const extensionId = /\bpstdio\.(?:pstdio|harness)-[a-z0-9-]+/g;
// Released core used this synthetic namespace without installing an extension. Only its
// migration may recognize it; other first-party ids in that file remain prohibited.
const isLegacyHostSetting = (file: string, id: string) =>
  file === "pst-db-migration/src/db/extension-preferences-upgrade.ts" && id === "pstdio.harness-params";

const packageRoot = path.resolve(import.meta.dir, "../../packages");

const filesUnder = (dir: string): string[] =>
  readdirSync(path.join(packageRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const file = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === "meta" ? [] : filesUnder(file);
    return /\.(sql|ts)$/.test(entry.name) && !entry.name.endsWith(".test.ts") ? [file] : [];
  });

describe("pst-db extension ownership", () => {
  test("migrations and database code name no extension ids", () => {
    const offenders = [
      "pst-db/src",
      "pst-db-migration/src",
      "pst-db-migration/drizzle",
      "pst-db-migration/drizzle-0.46",
    ]
      .flatMap(filesUnder)
      .filter(
        (file) =>
          !LEGACY_FILES.has(file) &&
          [...readFileSync(path.join(packageRoot, file), "utf8").matchAll(extensionId)].some(
            ([id]) => !isLegacyHostSetting(file, id),
          ),
      );

    expect(offenders).toEqual([]);
  });
});
