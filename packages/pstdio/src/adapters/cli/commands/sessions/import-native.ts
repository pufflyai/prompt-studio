import type { NativeSessionImport } from "pst-api-contracts";
import type { Arguments, Argv } from "yargs";
import { apiClient } from "@/features/api-client";
import { findProjectRoot, readConfig } from "@/features/config/config";

export const command = "import-native";
export const describe = "Import an existing agent conversation and continue it in Prompt Studio";
export const builder = (yargs: Argv) =>
  yargs
    .option("agent", { type: "string", demandOption: true, describe: "Enabled harness ID from pst agents list" })
    .option("agent-session-id", { type: "string", demandOption: true, describe: "Original session ID from the agent" })
    .option("project-id", { type: "string", describe: "Destination project (defaults to the current project)" })
    .option("workspace-id", { type: "string", describe: "Workspace ID or shorthand for the original working folder" })
    .option("title", { type: "string", describe: "Session title (defaults to the first user message)" });

interface Deps {
  importNative: (input: NativeSessionImport) => Promise<{ id: string }>;
  log: (message: string) => void;
}

export const createHandler =
  (deps: Deps = { importNative: (input) => apiClient().sessions.imports.native(input), log: console.log }) =>
  async (args: Arguments<Omit<NativeSessionImport, "projectId"> & { projectId?: string }>) => {
    const root = args.projectId ? undefined : findProjectRoot(process.cwd());
    const projectId = args.projectId ?? (root && readConfig(root)?.project_id);
    if (!projectId) throw new Error("Run inside a Prompt Studio project or supply --project-id.");
    const session = await deps.importNative({
      projectId,
      workspaceId: args.workspaceId,
      agent: args.agent,
      agentSessionId: args.agentSessionId,
      title: args.title,
    });
    deps.log(JSON.stringify(session));
  };
export const handler = createHandler();
