import { definePage, defineView, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { Action, Include, Live, Section, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { refresh } from "./commands";
import { deployedTestOutputView, deployedWorkspaceLogsView, stopDeployedWorkspace } from "./deployed-machine";
import { openDeployedPreview } from "./deployed-preview";
import { deployedMachineId, deployedPageRef, workspaceMutationSignIn } from "./lab-navigation";
import { deployedMachineKind } from "./resources";
import { monitoringRangeParam } from "./workspace-monitoring-range";
import { workspaceMonitoringDetailView } from "./workspace-monitoring-view";

export const machineView = defineView({
  id: "deployed-machine",
  title: l10n("cloud-workspaces.deployed-workspace", "Deployed workspace"),
  icon: "bot",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Live>
          {(_ctx, { renderer }) => {
            const machineId = deployedMachineId(renderer.resource?.id);
            const expectedCloudSignIn = workspaceMutationSignIn(renderer.resource);
            const metadata = renderer.resource?.metadata;
            const hasPreview = metadata?.projectPreview === true || metadata?.canOpenPreview === true;
            return (
              <Section id="actions">
                {hasPreview && renderer.resource?.id ? (
                  <Action
                    id="preview"
                    label={openDeployedPreview.title}
                    icon="external-link"
                    command={openDeployedPreview.ref}
                    params={{ machineId: renderer.resource.id }}
                  />
                ) : null}
                {metadata?.canStop === true && machineId ? (
                  <Action
                    id="stop"
                    label={l10n("cloud-workspaces.stop-workspace", "Shut down workspace")}
                    icon="square"
                    command={stopDeployedWorkspace.ref}
                    params={{ machineId, ...(expectedCloudSignIn && { expectedCloudSignIn }) }}
                  />
                ) : null}
                <Action id="refresh" label={l10n("cloud-workspaces.refresh", "Refresh")} command={refresh.ref} />
              </Section>
            );
          }}
        </Live>
        <Tabs>
          <Tab
            id="output"
            title={l10n("cloud-workspaces.test-output", "Test output")}
            icon={deployedTestOutputView.icon}
          >
            <Include view={deployedTestOutputView} />
          </Tab>
          <Tab
            id="logs"
            title={l10n("cloud-workspaces.workspace-logs", "Workspace logs")}
            icon={deployedWorkspaceLogsView.icon}
          >
            <Include view={deployedWorkspaceLogsView} />
          </Tab>
          <Tab
            id="monitoring"
            title={l10n("cloud-workspaces.monitoring", "Monitoring")}
            icon={workspaceMonitoringDetailView.icon}
          >
            <Include view={workspaceMonitoringDetailView} />
          </Tab>
        </Tabs>
      </>
    ),
  },
});

export const deployedMachinePage = definePage({
  id: "deployed-machine",
  title: l10n("cloud-workspaces.deployed-workspace", "Deployed workspace"),
  icon: "bot",
  path: "cloud-control-deployed-machine",
  mode: workbenchModes.project,
  parent: deployedPageRef,
  resource: { kinds: [deployedMachineKind.ref] },
  params: { "monitoring-range": monitoringRangeParam },
  view: machineView.ref,
});
