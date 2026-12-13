import { join } from "node:path";
import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { diagnosticError } from "../command-diagnostics";
import { publishBranchTemplate } from "./branch-templates";
import { runnerConfig } from "./cloud-runner";
import { collectRun } from "./collection";
import { connectionApi } from "./connection";
import { enqueueEnvironmentCleanup, resumeEnvironmentCleanups } from "./environment-cleanup";
import { changed } from "./events";
import { kitoStorage, kitoWorkflowPath } from "./kito-workflow";
import { enqueueRunLog } from "./run-log";
import type { RunDeps } from "./runs";
import { gcsStorage } from "./storage";

let cachedToken: { value: string; until: number } | undefined;

// The developer's Application Default Credentials; refreshed by gcloud, never stored here.
async function googleToken(ctx: ExtensionContextBase) {
  if (cachedToken && cachedToken.until > Date.now()) return cachedToken.value;
  const result = await ctx.process.run({
    command: ["gcloud", "auth", "application-default", "print-access-token"],
    timeoutMs: 30_000,
  });
  if (result.exitCode !== 0)
    throw diagnosticError(
      "google_login_missing",
      `Google login is missing. Run: gcloud auth application-default login\n${result.stderr.trim()}`,
    );
  cachedToken = { value: result.stdout.trim(), until: Date.now() + 30 * 60_000 };
  return cachedToken.value;
}

export async function projectRoot(ctx: ExtensionContextBase) {
  const workspace = ctx.workspaceId ? await ctx.workspaces.get(ctx.workspaceId) : await ctx.workspaces.getDefault();
  const root = workspace?.rootPath ?? (await ctx.workspaces.getDefault())?.rootPath;
  if (!root) throw diagnosticError("repository_folder_missing", "Pass --path with the repository folder to test.");
  return root;
}

export async function readSavedLog(ctx: ExtensionContextBase, runId: string) {
  if (!ctx.extensionFiles) throw diagnosticError("run_log_folder_missing", "This project has no folder for run logs.");
  return ctx.extensionFiles.readText(`runs/${runId}.log`);
}

export async function checkAccess(ctx: ExtensionContextBase, kitoWorkflow: boolean) {
  if (kitoWorkflow) await connectionApi(ctx.connections)({ method: "GET", path: `${kitoWorkflowPath}/status` });
  else await googleToken(ctx);
}

export async function runDeps(
  ctx: ExtensionContextBase,
  options: { recover?: boolean; runId?: string } = {},
): Promise<RunDeps> {
  const { settings, problems, kitoWorkflow, api, binding } = await runnerConfig(ctx, options.runId);
  if (problems.length)
    throw diagnosticError("controller_setup", `Remote testing is not configured. ${problems.join(" ")}`);
  if (options.recover !== false) await resumeEnvironmentCleanups(ctx);
  return {
    projectId: ctx.projectId,
    api,
    binding,
    cleanupEnvironment: (input) => enqueueEnvironmentCleanup(ctx, input),
    collectRunLog: (runId) => enqueueRunLog(ctx, runId),
    recoverRun: (runId) =>
      ctx.automation
        .enqueue({
          command: collectRun.ref,
          input: { params: { runId } },
          key: `remote-tests:collect:${runId}:first`,
        })
        .catch((error) => {
          ctx.logger.error(`Could not admit collector for uncertain submission ${runId}: ${String(error)}`);
          throw error;
        }),
    publishTemplate: binding
      ? async (kind) => binding[kind]
      : (kind, source, signal) => publishBranchTemplate(ctx, kind, source, signal),
    kitoWorkflow,
    storage: kitoWorkflow
      ? kitoStorage(api)
      : gcsStorage({
          bucket: settings.storageBucket,
          signer: settings.signerAccount,
          token: () => googleToken(ctx),
        }),
    store: ctx.storage,
    process: ctx.process,
    settings,
    async saveLog(runId, text) {
      const path = `runs/${runId}.log`;
      if (!ctx.extensionFiles)
        throw diagnosticError("run_log_folder_missing", "This project has no folder for run logs.");
      await ctx.extensionFiles.writeText(path, text);
      const root = (await ctx.workspaces.getDefault())?.rootPath;
      // The host keeps extension files under the extension ID.
      return root ? join(root, ".pstdio/extension-storage", ctx.extensionId, path) : path;
    },
    readSavedLog: (runId) => readSavedLog(ctx, runId),
    changed: () => ctx.events.emit(changed, {}),
  };
}

export { changed, googleToken };
