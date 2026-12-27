import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { legacyExtensionApi, recordsExtensionApi } from "pst-api-contracts/extension-host";
import {
  acceptPreparedRevision,
  prepareExtensionRevision,
  readAcceptedRevision,
  stopExtensionPreparation,
} from "pst-extensions";
import { hashExtensionSource, loadExtensionSource } from "./extension-runtime";
import { exportPreparedReleaseBundle, importPreparedReleaseBundle } from "./prepared-release-bundle";
import { createExtensionSourceCache } from "./project-extension-runtime-sources";

const home = process.env.PSTDIO_HOME;
const roots: string[] = [];
afterEach(async () => {
  await stopExtensionPreparation();
  if (home === undefined) delete process.env.PSTDIO_HOME;
  else process.env.PSTDIO_HOME = home;
  for (const root of roots.splice(0)) rmSync(root, { force: true, recursive: true });
});

const adopt = async (prebuilt = false) => {
  const root = mkdtempSync(join(tmpdir(), "adopted-source-cutover-"));
  roots.push(root);
  process.env.PSTDIO_HOME = join(root, "home");
  const source = join(root, "source");
  await Bun.write(
    join(source, "package.json"),
    JSON.stringify({
      publisher: "test",
      name: "cutover",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: "^0.7.0" },
    }),
  );
  const command = (value: string) =>
    `export default { commands: [{ id: "get", ref: { kind: "command", id: "get" }, title: "Get", run: async () => "${value}" }] };`;
  const entry = join(source, "extension.ts");
  writeFileSync(entry, command("accepted"));
  const previous = await prepareExtensionRevision(source, { extensionApiMode: legacyExtensionApi });
  if (prebuilt) {
    const sourceSha256 = "a".repeat(64);
    const archive = await exportPreparedReleaseBundle(previous, sourceSha256);
    const path = join(root, "runtime.tgz");
    await Bun.write(path, archive.bytes);
    const release = await importPreparedReleaseBundle(
      { path, descriptor: archive.descriptor, sourceSha256 },
      source,
      hashExtensionSource(source),
      false,
      legacyExtensionApi,
    );
    // Main shipped 0.7 before accepted pointers named the storage provider.
    await acceptPreparedRevision(source, { ...release, extensionApiMode: undefined });
  } else {
    await acceptPreparedRevision(source, previous);
  }
  await stopExtensionPreparation();
  const marker = join(root, "executed");
  writeFileSync(
    entry,
    `import { writeFileSync } from "node:fs"; writeFileSync(${JSON.stringify(marker)}, "draft"); ${command("draft")}`,
  );
  return { source, marker, previous };
};

test("Records rebuilds the adopted PGlite 0.7 command without importing an offline draft", async () => {
  const { source, marker, previous } = await adopt();
  const loaded = await loadExtensionSource(source, { accepted: true, extensionApiMode: recordsExtensionApi });
  expect(loaded.diagnostics).toEqual([]);
  const commands = loaded.definition.commands as { run: () => Promise<string> }[];
  expect(await commands[0]!.run()).toBe("accepted");
  expect(existsSync(marker)).toBe(false);
  expect(loaded.preparedRevision?.id).not.toBe(previous.id);
  expect(loaded.preparedRevision?.extensionApiMode).toEqual(recordsExtensionApi);
  expect((await readAcceptedRevision(source, recordsExtensionApi))?.id).toBe(loaded.preparedRevision?.id);
});

test("a shipping prebuilt acceptance cannot silently become an edited source on Records", async () => {
  const { source, marker } = await adopt(true);
  const cache = createExtensionSourceCache({ extensionApiMode: recordsExtensionApi });
  const result = await cache.load({ source_path: source, source_kind: "local_path" });
  expect(result?.source.definition.commands).toBeUndefined();
  expect(result?.diagnostics[0]?.message).toContain("Reload");
  expect(existsSync(marker)).toBe(false);
  expect((await readAcceptedRevision(source, legacyExtensionApi))?.prebuiltRelease).toBe(true);
});

test("Records requires Reload to adopt a draft after eviction of the PGlite snapshot", async () => {
  const { source, marker, previous } = await adopt();
  rmSync(previous.packagePath, { recursive: true, force: true });
  const activate = () => loadExtensionSource(source, { accepted: true, extensionApiMode: recordsExtensionApi });
  const blocked = await activate();
  expect(blocked.definition.commands).toBeUndefined();
  expect(blocked.diagnostics[0]?.message).toContain("Reload");
  expect(existsSync(marker)).toBe(false);

  const replacement = await prepareExtensionRevision(source, { extensionApiMode: recordsExtensionApi });
  await acceptPreparedRevision(source, replacement, { expectedState: null });
  const loaded = await activate();
  expect(loaded.diagnostics).toEqual([]);
  const commands = loaded.definition.commands as { run: () => Promise<string> }[];
  expect(await commands[0]!.run()).toBe("draft");
  expect(existsSync(marker)).toBe(true);
});
