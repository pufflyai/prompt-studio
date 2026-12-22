import { realpath } from "node:fs/promises";
import { defineCommand, l10n, workbenchResourceKinds, workspaceSlots } from "@pstdio/sdk/extensions";
import { openDeployedMachine } from "../deployed-machine";
import { cloudMachineResourceId } from "../lab-navigation";
import { usesSignedInRunner } from "./cloud-runner";
import { startCollection } from "./collection";
import { runDeps } from "./context";
import { startRun } from "./runs";

export const previewWorkspace = defineCommand({
  id: "preview.workspace",
  title: l10n("cloud-workspaces.run-preview", "Run preview"),
  mutating: true,
  menus: [
    {
      slot: workspaceSlots.headerOverflow,
      icon: "play",
      when: {
        resourceType: [workbenchResourceKinds.workspace],
        metadata: { workspaceReadOnly: false, workspaceExecutionKind: "local", workspaceProviderState: "ready" },
      },
    },
  ],
  async run(ctx) {
    const target = ctx.resource;
    const unavailable = "Choose a ready local workspace to run a Cloud preview.";
    if (
      !target?.id ||
      target.type !== "workspace" ||
      target.extensionId !== "pstdio" ||
      target.projectId !== ctx.projectId ||
      target.device ||
      target.metadata?.workspaceReadOnly
    )
      throw new Error(unavailable);
    const workspace = await ctx.workspaces.get(target.id);
    if (
      !workspace?.rootPath ||
      workspace.id !== target.id ||
      (workspace.projectId && workspace.projectId !== ctx.projectId) ||
      workspace.executionKind !== "local" ||
      workspace.providerState !== "ready" ||
      workspace.device ||
      workspace.initializing ||
      workspace.setupError ||
      workspace.capabilities?.files === "none"
    )
      throw new Error(unavailable);
    const signedIn = "Run preview requires the signed-in Cloud runner. Check Cloud Control settings.";
    if (!usesSignedInRunner(await ctx.settings.all())) throw new Error(signedIn);
    const deps = await runDeps(ctx);
    if (!deps.binding) throw new Error(signedIn);
    const root = workspace.rootPath;
    // Git otherwise walks up to a parent repository and includes unrelated history.
    const git = await ctx.process.run({
      command: ["git", "-C", root, "rev-parse", "--show-toplevel"],
      timeoutMs: 10000,
    });
    if (git.exitCode !== 0 || (await realpath(git.stdout.trimEnd())) !== (await realpath(root)))
      throw new Error("Open the root of a Git repository to run a Cloud preview.");
    await ctx.notify.toast({ type: "info", message: "Preparing the selected workspace for Cloud preview…" });
    const { record } = await startRun(deps, { root, kind: "preview", timeoutMinutes: 60 }, ctx.signal);
    try {
      await startCollection(ctx, record.runId);
      const machineId = cloudMachineResourceId(deps.binding.account, record.environmentId);
      await openDeployedMachine.run(ctx, { machineId });
    } catch (cause) {
      throw new Error(
        `Cloud accepted preview ${record.environmentId}. Check Cloud Control before retrying or use runs show --run-id ${record.runId}.`,
        { cause },
      );
    }
    return { workspaceId: record.environmentId, runId: record.runId };
  },
});
