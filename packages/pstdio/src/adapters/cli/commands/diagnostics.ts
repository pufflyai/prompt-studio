import { resolve } from "node:path";
import type { Argv } from "yargs";
import { exportDiagnostics, readRuntimeInventory } from "@/features/diagnostics";

const command = "diagnostics <action>";
const describe = "Export a private diagnostic summary without opening a project";
const builder = (yargs: Argv) =>
  yargs
    .positional("action", { choices: ["export"] as const })
    .option("out", { type: "string", describe: "New ZIP file to write" });
const handler = async (argv: { out?: string }) => {
  const inventory = await readRuntimeInventory();
  console.log(
    exportDiagnostics(resolve(argv.out ?? `pstdio-diagnostics-${Date.now()}.zip`), undefined, undefined, inventory),
  );
};

export const diagnosticsCommand = { command, describe, builder, handler };
