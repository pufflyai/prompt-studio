import { resolve } from "node:path";
import { exportExtension } from "pstdio-extensions/distribution";
import type { Arguments, Argv } from "yargs";

export const command = "export [folder]";
export const describe = "Export an extension as a ZIP file to share";
export const builder = (yargs: Argv) =>
  yargs
    .positional("folder", { type: "string", default: ".", describe: "Extension folder" })
    .option("out-dir", { type: "string", default: ".", describe: "ZIP output folder" });
export const handler = async (argv: Arguments<{ folder: string; "out-dir": string }>) => {
  const exported = await exportExtension(resolve(argv.folder));
  const path = resolve(argv["out-dir"], exported.filename);
  await Bun.write(path, exported.bytes);
  console.log(path);
};
