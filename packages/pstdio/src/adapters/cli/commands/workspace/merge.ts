import type { Arguments, Argv } from "yargs";
import { findProjectRoot, readConfig } from "@/features/config/config";
import { mergeWorkspace as defaultMergeWorkspace } from "@/features/workspaces/merge-workspace";

export const command = "merge";
export const describe = "Squash-merge workspace changes into the current branch";

export const builder = (yargs: Argv) =>
  yargs
    .option("id", { type: "string", demandOption: true, describe: "Workspace shorthand, or workspace ID for replay" })
    .option("delete-workspace", { type: "boolean", describe: "Delete workspace after merge" })
    .option("replay-commit", { type: "string", describe: "Run the merge hooks again for a committed workspace merge" })
    .option("cleanup-commit", { type: "string", describe: "Retry cleanup for a committed workspace merge" })
    .conflicts("delete-workspace", ["replay-commit", "cleanup-commit"])
    .conflicts("replay-commit", "cleanup-commit");

type MergeArgs = {
  id: string;
  "delete-workspace"?: boolean;
  "replay-commit"?: string;
  "cleanup-commit"?: string;
};

type Deps = {
  cwd: () => string;
  findProjectRoot: typeof findProjectRoot;
  readConfig: typeof readConfig;
  mergeWorkspace: typeof defaultMergeWorkspace;
};

const defaultDeps: Deps = {
  cwd: () => process.cwd(),
  findProjectRoot,
  readConfig,
  mergeWorkspace: defaultMergeWorkspace,
};

export const createHandler =
  (deps: Deps = defaultDeps) =>
  async (argv: Arguments<MergeArgs>) => {
    const replayCommit = argv["replay-commit"];
    if (replayCommit !== undefined && !replayCommit.trim()) throw new Error("--replay-commit requires a commit SHA.");
    const cleanupCommit = argv["cleanup-commit"];
    if (cleanupCommit !== undefined && !cleanupCommit.trim())
      throw new Error("--cleanup-commit requires a commit SHA.");
    const root = deps.findProjectRoot(deps.cwd());
    if (!root) throw new Error("Not inside a pstdio project.");

    const config = deps.readConfig(root);
    if (!config) throw new Error("Not inside a pstdio project. Run 'pstdio projects create' first.");

    await deps.mergeWorkspace({
      projectId: config.project_id,
      workspaceShorthand: argv.id,
      deleteAfter: argv["delete-workspace"],
      ...(replayCommit === undefined ? {} : { replayCommit }),
      ...(cleanupCommit === undefined ? {} : { cleanupCommit }),
    });
  };

export const handler = createHandler();
