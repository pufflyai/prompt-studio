import { defineCommand, l10n, params } from "@pstdio/sdk/extensions";
import { diagnosticError } from "./command-diagnostics";
import { getDeployed } from "./deployed-controller";
import { canOpenDeployedPreview } from "./deployed-machine-resource";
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
    machineId: params.text({ label: l10n("cloud-workspaces.machine-id", "Machine ID"), resolvedFrom: "resource" }),
  },
  async run(ctx, input) {
    const id = input.machineId ?? ctx.resource?.id;
    if (!id) throw diagnosticError("preview_workspace_missing", "Choose a deployed preview workspace.");
    const machine = await getDeployed<ControllerMachine>(ctx.connections, machinePath(id), ctx.signal);
    if (!canOpenDeployedPreview(machine))
      throw diagnosticError(
        "preview_workspace_unavailable",
        "Choose a ready workspace started with Run Prompt Studio.",
      );

    const preview = await openPreview(ctx, machine.id, machine.metadata?.kito_workflow === "true");
    ctx.navigation.open({ kind: "href", href: preview.url });
    return preview;
  },
});
