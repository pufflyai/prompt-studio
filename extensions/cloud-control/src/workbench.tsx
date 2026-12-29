import {
  defineNavigationItem,
  definePage,
  defineView,
  l10n,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Action, Include, Live, Section, Tab, Tabs } from "@pstdio/sdk/extensions/components";
import { catalogView } from "./catalog-view";
import { psxTitle, psxView, usersTitle, usersView } from "./deployed-directory";
import { deployedMachinesView, deployedTemplatesView } from "./deployed-workbench";
import { startInstance, stopInstance } from "./instance-commands";
import { removeInstance } from "./instance-removal";
import { instancesFor } from "./instances";
import { labCommands } from "./lab-commands";
import { instancesPageRef } from "./lab-navigation";
import { machinesView, templatesView, workspacesView } from "./native-tables";
import { changed, deployedInstanceKind, instanceKind } from "./resources";

import { workspaceMonitoringView } from "./workspace-monitoring-view";

export const relayMonitoringView = defineView({
  id: "relay-monitoring",
  title: l10n("cloud-workspaces.relay-monitoring", "Relay monitoring"),
  icon: "activity",
  body: {
    kind: "webview",
    entry: packageAsset("./relay/main.tsx", import.meta.url),
    capabilities: ["commands.execute", "commands.query"],
  },
});

export const cloudDevicesView = defineView({
  id: "devices",
  title: l10n("cloud-workspaces.devices", "Your devices"),
  icon: "monitor",
  body: {
    kind: "webview",
    entry: packageAsset("./cloud-devices-view.tsx", import.meta.url),
    capabilities: ["account.read"],
  },
});

export const cloudLogsView = defineView({
  id: "service-logs",
  title: l10n("cloud-workspaces.logs", "Logs"),
  icon: "scroll-text",
  body: {
    kind: "webview",
    entry: packageAsset("./relay/logs-webview.tsx", import.meta.url),
    capabilities: ["commands.query"],
  },
});

export const instancesView = defineView({
  id: "instances",
  title: l10n("cloud-workspaces.control", "Cloud Control"),
  icon: "cloud",
  body: {
    kind: "composed",
    render: () => (
      <Tabs>
        <Tab id="workspaces" title={l10n("cloud-workspaces.title", "Cloud Workspaces")} icon={workspacesView.icon}>
          <Include view={workspacesView} />
        </Tab>
        <Tab id="relay" title={relayMonitoringView.title} icon={relayMonitoringView.icon}>
          <Include view={relayMonitoringView} />
        </Tab>
        <Tab id="service-logs" title={cloudLogsView.title} icon={cloudLogsView.icon}>
          <Include view={cloudLogsView} />
        </Tab>
        <Tab id="devices" title={cloudDevicesView.title} icon={cloudDevicesView.icon}>
          <Include view={cloudDevicesView} />
        </Tab>
      </Tabs>
    ),
  },
});

export const instancesPage = definePage({
  id: "instances",
  title: l10n("cloud-workspaces.control", "Cloud Control"),
  icon: "cloud",
  path: "cloud-control",
  mode: workbenchModes.project,
  view: instancesView.ref,
});
export const deployedView = defineView({
  id: "deployed",
  title: l10n("cloud-workspaces.workspace-deployment", "Workspace deployment"),
  icon: "cloud",
  body: {
    kind: "composed",
    render: () => (
      <Tabs>
        <Tab
          id="monitoring"
          title={l10n("cloud-workspaces.monitoring", "Monitoring")}
          icon={workspaceMonitoringView.icon}
        >
          <Include view={workspaceMonitoringView} />
        </Tab>
        <Tab id="machines" title={l10n("cloud-workspaces.machines", "Machines")} icon={deployedMachinesView.icon}>
          <Include view={deployedMachinesView} />
        </Tab>
        <Tab id="templates" title={l10n("cloud-workspaces.templates", "Templates")} icon={deployedTemplatesView.icon}>
          <Include view={deployedTemplatesView} />
        </Tab>
        <Tab id="psx" title={psxTitle} icon={psxView.icon}>
          <Include view={psxView} />
        </Tab>
        <Tab id="users" title={usersTitle} icon={usersView.icon}>
          <Include view={usersView} />
        </Tab>
      </Tabs>
    ),
  },
});

export const deployedPage = definePage({
  id: "deployed",
  title: l10n("cloud-workspaces.workspace-deployment", "Workspace deployment"),
  icon: "cloud",
  path: "cloud-control-deployed",
  mode: workbenchModes.project,
  parent: instancesPageRef,
  params: { "monitoring-range": { type: "string", default: "day" } },
  resource: { kinds: [deployedInstanceKind.ref] },
  view: deployedView.ref,
});
export const catalogPage = definePage({
  id: "catalog",
  title: l10n("cloud-workspaces.template-catalog", "Template catalog"),
  icon: "package",
  path: "cloud-control-templates",
  mode: workbenchModes.project,
  parent: instancesPageRef,
  view: catalogView.ref,
});
export const instanceView = defineView({
  id: "instance",
  title: l10n("cloud-workspaces.pocketcoder-instance", "PocketCoder instance"),
  icon: "server",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Live refreshEvents={[changed]}>
          {async (ctx, { renderer }) => {
            const instances = await instancesFor(ctx.projectId).list();
            const current = renderer.resource?.id;
            return (
              <>
                <Section id="instances" label={l10n("cloud-workspaces.pocketcoder-instances", "PocketCoder instances")}>
                  {instances
                    .filter((instance) => instance.state === "running" || instance.id === current)
                    .sort((a, b) => Number(b.state === "running") - Number(a.state === "running"))
                    .map((instance) => (
                      <Action
                        key={instance.id}
                        id={instance.id}
                        label={instance.state === "running" ? instance.name : `${instance.name} (stopped)`}
                        icon="server"
                        selected={instance.id === current}
                        command={labCommands["lab.select"].ref}
                        params={{ instance: instance.id }}
                      />
                    ))}
                </Section>
                <Section id="manage">
                  <Action
                    id="browse"
                    label={l10n("cloud-workspaces.manage-instances", "Manage instances")}
                    icon="server"
                    open={{ kind: "page", page: instancesPageRef }}
                  />
                  {current ? (
                    <>
                      <Action
                        id="start"
                        label={l10n("cloud-workspaces.start-instance", "Start instance")}
                        icon="play"
                        command={startInstance.ref}
                        params={{ instanceId: current }}
                      />
                      <Action
                        id="stop"
                        label={l10n("cloud-workspaces.stop-instance", "Stop instance")}
                        icon="square"
                        command={stopInstance.ref}
                        params={{ instanceId: current }}
                      />
                      {instances.find((instance) => instance.id === current)?.state === "stopped" && (
                        <Action
                          id="remove"
                          label={l10n("cloud-workspaces.remove-instance", "Remove instance")}
                          icon="trash-2"
                          command={removeInstance.ref}
                          params={{ instanceId: current }}
                        />
                      )}
                    </>
                  ) : null}
                </Section>
              </>
            );
          }}
        </Live>
        <Tabs>
          <Tab id="machines" title={l10n("cloud-workspaces.machines", "Machines")} icon={machinesView.icon}>
            <Include view={machinesView} />
          </Tab>
          <Tab id="templates" title={l10n("cloud-workspaces.templates", "Templates")} icon={templatesView.icon}>
            <Include view={templatesView} />
          </Tab>
        </Tabs>
      </>
    ),
  },
});

export const instancePage = definePage({
  id: "instance",
  title: l10n("cloud-workspaces.pocketcoder-instance", "PocketCoder instance"),
  icon: "server",
  path: "cloud-control-instance",
  mode: workbenchModes.project,
  parent: instancesPageRef,
  resource: { kinds: [instanceKind.ref] },
  view: instanceView.ref,
});
export const navigation = defineNavigationItem({
  id: "cloud-control",
  label: l10n("cloud-workspaces.control", "Cloud Control"),
  icon: "cloud",
  owner: workbenchModes.project,
  slot: "content",
  action: { kind: "page", page: instancesPage.ref, intent: "restore" },
});
