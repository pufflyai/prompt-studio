import { strict as assert } from "node:assert";
import { mkdirSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import {
  acceptPreparedRevision,
  type PreparedExtensionRevision,
  preparedRevisionState,
  readAcceptedRevision,
  stopExtensionPreparation,
} from "pstdio-extensions";
import { preparationHostIdentity } from "pstdio-extensions/prepared-cache";

const [root, mode] = process.argv.slice(2);
const source = join(root!, "source");
// Both artifacts belong to this process. Exercise activation without spawning a bundler.
const artifact = (version: string): PreparedExtensionRevision => {
  const packagePath = join(root!, version);
  const entryPath = join(packagePath, "extension.js");
  const manifest = {
    id: "test.upgrade",
    publisher: "test",
    name: "upgrade",
    version,
    main: "./extension.js",
    enginesPstdio: `^${EXTENSION_API_VERSION}`,
  };
  mkdirSync(packagePath);
  writeFileSync(join(packagePath, "package.json"), JSON.stringify(manifest));
  writeFileSync(entryPath, "export default { commands: [] };");
  return {
    id: version,
    loadKey: version,
    sourceHash: version,
    diagnostics: [],
    manifest,
    host: preparationHostIdentity(),
    entryPath,
    packagePath,
  };
};

try {
  const first = artifact("1.0.0");
  await acceptPreparedRevision(source, first);
  await stopExtensionPreparation();

  // Only the disposable copy changes. The process that loaded it stays alive.
  const copy = join(root!, process.platform === "win32" ? "bun.exe" : "bun");
  const stamp = statSync(copy);
  utimesSync(copy, stamp.atime, new Date(stamp.mtimeMs + 2000));
  if (mode === "api") await import("./extension-preparation");
  const previous = await readAcceptedRevision(source);
  assert.equal(previous?.id, first.id);
  const next = artifact("1.0.1");
  await acceptPreparedRevision(source, next, { expectedState: preparedRevisionState(previous) });
  assert.equal((await readAcceptedRevision(source))?.manifest.version, "1.0.1");
} finally {
  await stopExtensionPreparation(false);
}
