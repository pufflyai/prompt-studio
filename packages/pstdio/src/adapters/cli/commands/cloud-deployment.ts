import type { Arguments, Argv } from "yargs";
import { apiClient } from "@/features/api-client";

export const command = "cloud-deployment [origin]";
export const describe = "Read or change this device’s Prompt Studio Cloud deployment";
export const builder = (yargs: Argv) =>
  yargs
    .positional("origin", { type: "string", describe: "HTTPS origin of the deployment" })
    .option("reset", { type: "boolean", describe: "Use the host’s configured or default deployment" })
    .option("confirm", { type: "boolean", describe: "Confirm signing out when switching deployments" })
    .conflicts("reset", "origin");

export const handler = async (args: Arguments<{ origin?: string; reset?: boolean; confirm?: boolean }>) => {
  const account = apiClient().account;
  const status =
    args.origin || args.reset
      ? await account.selectDeployment({ deploymentOrigin: args.origin ?? null, confirmed: args.confirm })
      : await account.deployment();
  console.log(JSON.stringify(status));
};
