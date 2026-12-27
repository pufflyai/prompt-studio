import type { ViewContribution } from "@pstdio/sdk/extensions";
import {
  defineNavigationItem,
  definePage,
  defineView,
  type Localizable,
  l10n,
  type PlacementTabPresentation,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Live, NavigationAction, renderView, Section } from "@pstdio/sdk/extensions/components";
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

export const renderInstances = <V extends ViewContribution>(view: V) =>
  renderView(view, (body) => (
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
                    <NavigationAction
                      key={instance.id}
                      id={instance.id}
                      label={instance.state === "running" ? instance.name : `${instance.name} (stopped)`}
                      icon="server"
                      selected={instance.id === current}
                      action={{
                        kind: "command",
                        target: { command: labCommands["lab.select"].ref, params: { instance: instance.id } },
                      }}
                    />
                  ))}
              </Section>
              <Section id="manage">
                <NavigationAction
                  id="browse"
                  label={l10n("cloud-workspaces.manage-instances", "Manage instances")}
                  icon="server"
                  action={{ kind: "page", page: instancesPageRef }}
                />
                {current ? (
                  <>
                    <NavigationAction
                      id="start"
                      label={l10n("cloud-workspaces.start-instance", "Start instance")}
                      icon="play"
                      action={{
                        kind: "command",
                        target: { command: startInstance.ref, params: { instanceId: current } },
                      }}
                    />
                    <NavigationAction
                      id="stop"
                      label={l10n("cloud-workspaces.stop-instance", "Stop instance")}
                      icon="square"
                      action={{
                        kind: "command",
                        target: { command: stopInstance.ref, params: { instanceId: current } },
                      }}
                    />
                    {instances.find((instance) => instance.id === current)?.state === "stopped" && (
                      <NavigationAction
                        id="remove"
                        label={l10n("cloud-workspaces.remove-instance", "Remove instance")}
                        icon="trash-2"
                        action={{
                          kind: "command",
                          target: { command: removeInstance.ref, params: { instanceId: current } },
                        }}
                      />
                    )}
                  </>
                ) : null}
              </Section>
            </>
          );
        }}
      </Live>
      {body}
    </>
  ));
const instanceTab = (label: Localizable<string>) => ({ query: () => ({ label }) }) satisfies PlacementTabPresentation;

// The deployment page is resource-backed, so untitled tabs would all show the controller name.
const deploymentTab = (label: Localizable<string>) => ({ query: () => ({ label }) }) satisfies PlacementTabPresentation;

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

export const instancesPage = definePage({
  id: "instances",
  title: l10n("cloud-workspaces.control", "Cloud Control"),
  icon: "cloud",
  path: "cloud-control",
  mode: workbenchModes.project,
  main: { kind: "panels", landing: "workspaces" },
  slots: [
    {
      id: "workspaces",
      region: "main",
      order: 0,
      tab: { query: () => ({ label: l10n("cloud-workspaces.title", "Cloud Workspaces") }) },
      item: { kind: "view", view: workspacesView.ref, presence: "open" },
    },
    {
      id: "relay",
      region: "main",
      order: 1,
      tab: { query: () => ({ label: relayMonitoringView.title }) },
      item: { kind: "view", view: relayMonitoringView.ref, presence: "open" },
    },
    {
      id: "service-logs",
      region: "main",
      order: 2,
      tab: { query: () => ({ label: cloudLogsView.title }) },
      item: { kind: "view", view: cloudLogsView.ref, presence: "open" },
    },
    {
      id: "devices",
      region: "main",
      order: 3,
      tab: { query: () => ({ label: cloudDevicesView.title }) },
      item: { kind: "view", view: cloudDevicesView.ref, presence: "open" },
    },
  ],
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
  main: { kind: "panels", landing: "monitoring" },
  slots: [
    {
      id: "monitoring",
      region: "main",
      order: 0,
      tab: deploymentTab(l10n("cloud-workspaces.monitoring", "Monitoring")),
      item: { kind: "view", view: workspaceMonitoringView.ref, presence: "open" },
    },
    {
      id: "machines",
      region: "main",
      order: 1,
      tab: deploymentTab(l10n("cloud-workspaces.machines", "Machines")),
      item: { kind: "view", view: deployedMachinesView.ref, presence: "open" },
    },
    {
      id: "templates",
      region: "main",
      order: 2,
      tab: deploymentTab(l10n("cloud-workspaces.templates", "Templates")),
      item: { kind: "view", view: deployedTemplatesView.ref, presence: "open" },
    },
    {
      id: "psx",
      region: "main",
      order: 3,
      tab: deploymentTab(psxTitle),
      item: { kind: "view", view: psxView.ref, presence: "open" },
    },
    {
      id: "users",
      region: "main",
      order: 4,
      tab: deploymentTab(usersTitle),
      item: { kind: "view", view: usersView.ref, presence: "open" },
    },
  ],
});
export const catalogPage = definePage({
  id: "catalog",
  title: l10n("cloud-workspaces.template-catalog", "Template catalog"),
  icon: "package",
  path: "cloud-control-templates",
  mode: workbenchModes.project,
  parent: instancesPageRef,
  main: { kind: "view", presentation: "page", view: catalogView.ref, cardinality: "one" },
  slots: [],
});
export const instancePage = definePage({
  id: "instance",
  title: l10n("cloud-workspaces.pocketcoder-instance", "PocketCoder instance"),
  icon: "server",
  path: "cloud-control-instance",
  mode: workbenchModes.project,
  parent: instancesPageRef,
  resource: { kinds: [instanceKind.ref] },
  main: { kind: "panels", landing: "machines" },
  slots: [
    {
      id: "machines",
      region: "main",
      order: 0,
      tab: instanceTab(l10n("cloud-workspaces.machines", "Machines")),
      item: { kind: "view", view: machinesView.ref, presence: "open" },
    },
    {
      id: "templates",
      region: "main",
      order: 1,
      tab: instanceTab(l10n("cloud-workspaces.templates", "Templates")),
      item: { kind: "view", view: templatesView.ref, presence: "open" },
    },
  ],
});
export const navigation = defineNavigationItem({
  id: "cloud-control",
  label: l10n("cloud-workspaces.control", "Cloud Control"),
  icon: "cloud",
  owner: workbenchModes.project,
  slot: "content",
  action: { kind: "page", page: instancesPage.ref, intent: "restore" },
});
