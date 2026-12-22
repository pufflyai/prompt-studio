import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { cloudPreview } from "./cloud-preview";
import { diagnosticError } from "./command-diagnostics";
import { getDeployed, openNamedDeployedPreview, usesCloudAccount, workspaceTargetAccess } from "./deployed-controller";
import { canOpenDeployedPreview } from "./deployed-machine-resource";
import { deployedMachineId, selectedWorkspaceSignIn, workspaceMutationSignIn } from "./lab-navigation";
import { type ControllerMachine, machinePath } from "./machines";
import { deployedMachineActionsSlot } from "./resources";
import { openPreview } from "./testing/preview-bridge";

export { canOpenDeployedPreview } from "./deployed-machine-resource";

export const openDeployedPreview = defineCommand({
  id: "deployed.preview-open",
  title: l10n("cloud-workspaces.open-app-preview", "Open app preview"),
  cli: true,
  menus: [{ slot: deployedMachineActionsSlot, icon: "external-link", when: { metadata: { canOpenPreview: true } } }],
  params: {
    previewName: params.text({ label: l10n("cloud-workspaces.preview-name", "Preview name") }),
    machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), resolvedFrom: "resource" }),
  },
  async run(ctx, input) {
    const id = deployedMachineId(input.machineId ?? ctx.resource?.id);
    if (!id) throw diagnosticError("preview_workspace_missing", "Choose a deployed preview workspace.");
    const access = await workspaceTargetAccess(
      ctx,
      selectedWorkspaceSignIn(ctx.resource, input.machineId),
      workspaceMutationSignIn(ctx.resource),
    );
    const machine = await getDeployed<ControllerMachine>(access, machinePath(id), ctx.signal);
    if (usesCloudAccount(access)) {
      if (machine.state !== "ready")
        throw diagnosticError("preview_workspace_unavailable", "Choose a ready workspace.");
      const previews = await getDeployed<{ name: string; port: number }[]>(
        access,
        `${machinePath(machine.id)}/previews`,
        ctx.signal,
      );
      const requested = input.previewName?.trim();
      const selected = requested ? previews.find(({ name }) => name === requested) : previews[0];
      if (!selected) throw diagnosticError("preview_workspace_unavailable", "This workspace has no matching preview.");
      const link = await openNamedDeployedPreview(access, machine.id, selected.name, ctx.signal);
      const preview = cloudPreview(link, access.session.managerOrigin, machine.id, selected.name);
      ctx.navigation.open({ kind: "href", href: preview.url });
      return preview;
    }
    if (!canOpenDeployedPreview(machine))
      throw diagnosticError(
        "preview_workspace_unavailable",
        "Choose a ready workspace started with Run project preview.",
      );

    const preview = await openPreview(ctx, machine.id);
    ctx.navigation.open({ kind: "href", href: preview.url });
    return preview;
  },
});
