import { resolve } from "node:path";
import type { Argv } from "yargs";
import { exportDiagnostics } from "@/features/diagnostics";

export const command = "diagnostics <action>";
export const describe = "Export a private diagnostic summary without opening a project";
export const builder = (yargs: Argv) =>
  yargs
    .positional("action", { choices: ["export"] as const })
    .option("out", { type: "string", describe: "New ZIP file to write" });
export const handler = (argv: { out?: string }) => {
  console.log(exportDiagnostics(resolve(argv.out ?? `pstdio-diagnostics-${Date.now()}.zip`)));
};
