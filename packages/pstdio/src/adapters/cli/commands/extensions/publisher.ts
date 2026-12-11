import { resolve } from "node:path";
import type { Arguments, Argv } from "yargs";
import {
  credentialFile,
  defaultRegistry,
  publisherIdentity,
  registryMutation,
  savePublisherCredential,
} from "@/features/extensions/registry-publishing";
export const command = "publisher <action> <namespace> [credential-id]";
export const describe = "Register a publisher namespace and manage its publication credentials";
export const builder = (yargs: Argv) =>
  yargs
    .positional("action", { type: "string", choices: ["register", "create-token", "revoke-token"], demandOption: true })
    .positional("namespace", { type: "string", demandOption: true })
    .positional("credential-id", { type: "string" })
    .option("registry", { type: "string", default: defaultRegistry })
    .option("out-file", { type: "string", describe: "Private credential output file" });
export const handler = async (
  argv: Arguments<{
    action: string;
    namespace: string;
    "credential-id"?: string;
    registry: string;
    "out-file"?: string;
  }>,
) => {
  if (!/^[a-z][a-z0-9-]*$/.test(argv.namespace)) throw new Error("Invalid publisher namespace");
  const owner = await publisherIdentity();
  const path = `/api/publishers/${argv.namespace}`;
  if (argv.action === "register") {
    await registryMutation(argv.registry, path, owner);
    console.log(`Registered publisher ${argv.namespace}`);
  } else if (argv.action === "create-token") {
    const credential = await registryMutation(argv.registry, `${path}/tokens`, owner);
    const file = argv["out-file"] ? resolve(argv["out-file"]) : credentialFile(argv.registry, argv.namespace);
    await savePublisherCredential(file, credential);
    console.log(`Saved publisher credential ${credential.id} to ${file}`);
  } else {
    const id = argv["credential-id"];
    if (!id) throw new Error("revoke-token requires a credential ID");
    await registryMutation(argv.registry, `${path}/tokens/${encodeURIComponent(id)}`, owner, "DELETE");
    console.log(`Revoked publisher credential ${id}`);
  }
};
