import { registryVersionSchema } from "pstdio-extensions/distribution";
import type { Arguments, Argv } from "yargs";
import { defaultRegistry, publisherCredential, registryMutation } from "@/features/extensions/registry-publishing";

export const command = "withdraw <id> <release>";
export const describe = "Withdraw your extension release from new installations";
export const builder = (yargs: Argv) =>
  yargs
    .positional("id", { type: "string", demandOption: true })
    .positional("release", { type: "string", demandOption: true })
    .option("registry", { type: "string", default: defaultRegistry })
    .option("credential-file", { type: "string" });
export const handler = async (
  argv: Arguments<{ id: string; release: string; registry: string; "credential-file"?: string }>,
) => {
  const match = /^([a-z][a-z0-9-]*)\.([a-z][a-z0-9-]*)$/.exec(argv.id);
  if (!match) throw new Error("Use a full publisher.extension ID");
  registryVersionSchema.parse(argv.release);
  const token = await publisherCredential(argv.registry, match[1]!, argv["credential-file"]);
  await registryMutation(argv.registry, `/api/${match[1]}/${match[2]}/${argv.release}/withdraw`, token);
  console.log(`Withdrew ${argv.id}@${argv.release}`);
};
