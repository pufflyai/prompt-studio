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
  const { prepareRegistryPublication } = await import("pst-api/runtime");
  const { legacyExtensionApi } = await import("pst-api-contracts/extension-host");
  await prepareRegistryPublication(resolve(argv.archive), resolve(argv["out-dir"]), {
    runtime: true,
    preview: true,
    extensionApiMode: legacyExtensionApi,
  });
};
