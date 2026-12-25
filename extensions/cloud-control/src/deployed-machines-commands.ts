import type { ResourceRef } from "@pstdio/sdk/extensions";
import { defineCommand, l10n } from "@pstdio/sdk/extensions";
import { preference } from "./cloud-records";
import { listDeployed, workspaceAccess } from "./deployed-controller";
import { machineActionReason, projectDeployedMachineResource } from "./deployed-machine-resource";
import { dismissedDeployedMachineKey } from "./deployed-selection";
import { machineStateLabel } from "./machine-labels";
import { type ControllerMachine, isTerminal } from "./machines";
import { projectTemplateName } from "./project-template-history";

export interface DeployedMachineRow {
  id: string;
  name: string;
  state: ControllerMachine["state"];
  status: string;
  reason: string;
  template: string;
  version: string;
  createdAt: string;
  canStop: boolean;
  resource: ResourceRef;
}

export const listDeployedMachines = defineCommand({
  id: "deployed.machines-list",
  title: l10n("cloud-workspaces.list-deployed-workspaces", "List deployed workspaces"),
  cli: true,
  async run(ctx) {
    const access = await workspaceAccess(ctx);
    const machines = await listDeployed<ControllerMachine>(access, "/v1/workspaces");
    const dismissed = await Promise.all(
      machines.map(async ({ id }) => (await preference(ctx.storage, dismissedDeployedMachineKey(id, access))) === true),
    );
    const rows: DeployedMachineRow[] = [];
    for (const [index, machine] of machines.entries()) {
      if (dismissed[index]) continue;
      const projectTemplate = projectTemplateName(machine);
      const resource = projectDeployedMachineResource(ctx, machine, access);
      rows.push({
        id: machine.id,
        name: machine.external_id,
        state: machine.state,
        status: machineStateLabel(machine.state),
        reason: await machineActionReason(ctx, resource.id, machine),
        template: projectTemplate || machine.template.name,
        version: projectTemplate ? "" : machine.template.version,
        createdAt: machine.created_at,
        canStop: !isTerminal(machine) && machine.state !== "terminating",
        resource,
      });
    }
    return { rows };
  },
});

export const deployedMachinesCommands = { "deployed.machines-list": listDeployedMachines };
