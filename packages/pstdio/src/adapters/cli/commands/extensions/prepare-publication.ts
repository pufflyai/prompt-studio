import { resolve } from "node:path";
import type { Arguments, Argv } from "yargs";
export const command = "prepare-publication <archive>";
export const describe = "Prepare release artifacts without a publishing credential";
export const builder = (yargs: Argv) =>
  yargs
    .positional("archive", { type: "string", demandOption: true })
    .option("out-dir", { type: "string", demandOption: true });
export const handler = async (argv: Arguments<{ archive: string; "out-dir": string }>) => {
  if (process.env.PSX_PUBLISH_TOKEN)
    throw new Error("Publication preparation must run without a publishing credential");
  const { prepareRegistryPublication } = await import("pstdio-api/runtime");
  const { legacyExtensionApi, recordsExtensionApi } = await import("pstdio-api-contracts/extension-host");
  const { readExtensionPackage } = await import("pstdio-extensions/distribution");
  const { getExtensionApiVersionError } = await import("pstdio-extensions");
  const archive = resolve(argv.archive);
  const { manifest } = await readExtensionPackage(await Bun.file(archive).bytes());
  // A published release has one runtime bundle. Prefer the shipping host when the
  // source supports both APIs. Records-only authors can still publish for 0.7.
  const extensionApiMode = getExtensionApiVersionError(manifest.name, manifest.enginesPstdio, {
    extensionApiMode: legacyExtensionApi,
  })
    ? recordsExtensionApi
    : legacyExtensionApi;
  await prepareRegistryPublication(archive, resolve(argv["out-dir"]), {
    runtime: true,
    preview: true,
    extensionApiMode,
  });
};
