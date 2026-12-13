import { Stack, Text } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ProjectExtensionInstance, WorkbenchExtensionAutomationRecord } from "@pstdio/sdk/api";
import { SelectionInput } from "@pstdio/ui/param-editor";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ExtensionDetail } from "./extension-detail";

const extension: ProjectExtensionInstance = {
  id: "planner-instance",
  projectId: "project-1",
  extensionId: "pstdio.planner",
  icon: "Kanban",
  installedExtensionId: "installed-planner",
  installName: "pstdio-planner",
  name: "pstdio-planner",
  displayName: "Project Planner",
  version: "0.7.0",
  description: "Tickets, proposals and planning loops. Contributes the ticket board and planner views.",
  sourcePath: "/repo/.pstdio/extensions/pstdio-planner",
  scope: "repo",
  status: "loaded",
  lastLoadedAt: "2026-08-04T09:14:00.000Z",
  enabled: true,
  config: {},
  canUpgrade: false,
  updateAvailable: false,
};
const automations: WorkbenchExtensionAutomationRecord[] = [
  {
    id: "pstdio-planner.refine-tickets",
    localId: "refine-tickets",
    extensionId: "pstdio.planner",
    extensionInstanceId: "planner-instance",
    title: "Refine open tickets",
    cron: "0 6 * * *",
    commandId: "pstdio-planner.refine",
    enabled: true,
  },
  {
    id: "pstdio-planner.implement-tickets",
    localId: "implement-tickets",
    extensionId: "pstdio.planner",
    extensionInstanceId: "planner-instance",
    title: "Implement Todo tickets",
    cron: "0 7 * * *",
    commandId: "pstdio-planner.implement",
    enabled: false,
  },
];
const noop = () => {};
const metadata = {
  extensions: [],
  commands: [
    {
      id: "planner.createTicket",
      extensionId: "pstdio.planner",
      title: "Create ticket",
      cliPath: "tickets create",
    },
    { id: "planner.refineTicket", extensionId: "pstdio.planner", title: "Refine ticket" },
  ],
  menuContributions: [
    {
      id: "planner.menu.create",
      extensionId: "pstdio.planner",
      commandId: "planner.createTicket",
      slotId: "workbench.top.actions",
      label: "Create ticket",
    },
  ],
  commandPaletteContributions: [],
  keybindings: [
    {
      id: "planner.kb.create",
      extensionId: "pstdio.planner",
      commandId: "planner.createTicket",
      key: "mod+shift+t",
      hotkey: "mod+shift+t",
    },
  ],
  modes: [],
  pages: [],
  views: [],
  viewMenus: [],
  placements: [],
  resourceKinds: [],
  navigationItems: [],
  navigationTrees: [],
  statusBarItems: [],
  settingsPanels: [],
  diagnostics: [],
} as never;
const settings = [
  {
    key: "automation.enabled",
    extensionId: "pstdio.planner",
    type: "boolean",
    scope: "project",
    default: false,
    title: "Enable automations",
    description: "Allow scheduled planner loops to run in this project.",
    value: true,
    source: "stored",
  },
  {
    key: "board.defaultView",
    extensionId: "pstdio.planner",
    type: "string",
    scope: "project",
    enum: ["board", "list"],
    default: "board",
    title: "Default view",
    source: "default",
  },
] as never;
const meta: CanvasMeta<typeof ExtensionDetail> = {
  title: "Product/Settings/Extensions/Installed extension",
  component: ExtensionDetail,
  fullscreen: true,
  args: {
    extension,
    metadata,
    automations,
    diagnostics: [],
    settings,
    onToggle: noop,
    onToggleAutomation: noop,
    executeOptionCommand: async () => [],
    onChangeSetting: noop,
    onReload: noop,
    onUpgrade: noop,
    onUninstall: noop,
  },
};
export default meta;
type Story = CanvasFrame<typeof ExtensionDetail>;
export const ExtensionPack: Story = {
  description: "Installed packs keep their member list visible; deleting the pack keeps those tools.",
  args: {
    extension: {
      ...extension,
      extensionId: "pstdio.planning",
      displayName: "Planning",
      extensionPack: ["pstdio.planner", "pstdio.notes", "pstdio.base-themes"],
    },
  },
};
export const HarnessUnavailable: Story = {
  id: "projectsettings-extensiondetail--harness-unavailable",
  args: {
    extension: { ...extension, displayName: "Remote helper", extensionId: "example.remote" },
    unavailableHarnesses: [
      {
        id: "arbitrary-remote-provider-id",
        name: "Remote helper",
        supportsModels: false,
        capabilities: [],
        availability: { type: "NOT_FOUND", reason: "Connect a machine in this extension's settings." },
      },
    ],
  },
};
export const LongHarnessReason: Story = {
  id: "projectsettings-extensiondetail--long-harness-reason",
  args: {
    ...HarnessUnavailable.args,
    unavailableHarnesses: HarnessUnavailable.args!.unavailableHarnesses!.map((harness) => ({
      ...harness,
      availability: { type: "NOT_FOUND", reason: `RemoteEndpoint/${"a".repeat(280)}` },
    })),
  },
};
export const Loaded: Story = {
  id: "projectsettings-extensiondetail--loaded",
};
export const NoSettingsRegistered: Story = {
  args: { settings: [], automations: [] },
};
export const AutomationsWithoutSettings: Story = {
  args: { settings: [] },
};
export const CustomWorkflowSettings: Story = {
  id: "projectsettings-extensiondetail--custom-workflow-settings",
  args: {
    settingsViews: (
      <Stack gap="md" padding="lg">
        <Text textStyle="heading/S/semibold">Planner workflow</Text>
        <SelectionInput
          id="completed"
          name="Completed statuses"
          description="Statuses used for dependency completion."
          defaultValue={["done"]}
          multiSelect
          searchable
          fullWidth
          onChange={noop}
          options={[
            { id: "building", name: "Building", icon: "status-progress", color: "blue" },
            { id: "done", name: "Delivered", icon: "status-done", color: "green" },
          ]}
        />
      </Stack>
    ),
  },
};
// A local source is fixed where it lives, so the alert offers only Copy error.
export const FailedToLoad: Story = {
  id: "projectsettings-extensiondetail--failed-to-load",
  args: {
    extension: {
      ...extension,
      status: "error",
      lastError: {
        code: "extension_import_failed",
        message: "Cannot find module './features/loops/index.js' — imported from extension.js.",
      },
    },
  },
};
export const Disabled: Story = {
  id: "projectsettings-extensiondetail--disabled",
  args: {
    extension: { ...extension, enabled: false, status: "disabled" },
  },
};
// A second copy of an extension a project already runs stays off until someone picks it, so the
// source folder is the only thing that tells the two apart.
export const ConflictingSourceFolder: Story = {
  id: "projectsettings-extensiondetail--conflicting-source-folder",
  args: {
    extension: {
      ...extension,
      enabled: false,
      status: "disabled",
      sourcePath: "/Users/dev/work/second-checkout/.pstdio/extensions/pstdio-planner",
    },
  },
};
// A local source folder changed. Reloading adopts it; nothing is fetched from a release.
export const LocalChangesWaiting: Story = {
  id: "projectsettings-extensiondetail--local-changes-waiting",
  args: {
    extension: { ...extension, updateAvailable: true },
  },
};
export const UpgradeAvailable: Story = {
  id: "projectsettings-extensiondetail--upgrade-available",
  args: {
    extension: {
      ...extension,
      canUpgrade: true,
      scope: "global",
      sourcePath: "/home/user/.pstdio/extensions/pstdio-planner",
    },
  },
};
// A catalog extension can take a newer release, so the alert also offers Upgrade.
export const FailedCatalogExtension: Story = {
  id: "projectsettings-extensiondetail--failed-catalog-extension",
  args: {
    extension: {
      ...extension,
      canUpgrade: true,
      scope: "global",
      sourcePath: "/home/user/.pstdio/extensions/pstdio-planner",
      status: "error",
      lastError: {
        code: "extension_import_failed",
        message: "Cannot find module './features/loops/index.js' — imported from extension.js.",
      },
    },
  },
};
export const IncompatibleApi: Story = {
  id: "projectsettings-extensiondetail--incompatible-api",
  args: {
    extension: {
      ...extension,
      canUpgrade: true,
      scope: "global",
      sourcePath: "/home/user/.pstdio/extensions/pstdio-planner",
      status: "error",
      lastError: {
        code: "extension_manifest_unsupported_api_version",
        message:
          'Extension "pstdio-planner" targets extension API ^0.0.9 but this host provides 0.1.0. Upgrade the extension to its build for this host.',
      },
    },
  },
};
// A local source is fixed where it lives, so the alert offers Copy error but no Upgrade.
export const IncompatibleLocalSource: Story = {
  id: "projectsettings-extensiondetail--incompatible-local-source",
  args: {
    extension: {
      ...extension,
      displayName: "Font Editor",
      extensionId: "pstdio.font-editor",
      installName: "font-editor",
      name: "font-editor",
      sourcePath: "/repo/.pstdio/extensions/font-editor",
      status: "error",
      lastError: {
        code: "extension_manifest_unsupported_api_version",
        message:
          'Extension "font-editor" targets extension API ^0.0.9 but this host provides 0.1.0. Fix the extension source: make it work with extension API 0.1.0, then add "^0.1.0" to engines.pstdio in its package.json.',
      },
    },
  },
};

export const RestartAfterQuotaReset: Story = {
  args: {
    extension: {
      ...extension,
      displayName: "Claude Code",
      extensionId: "pstdio.harness-claude-code",
      name: "harness-claude-code",
    },
    automations: [],
    settings: [
      {
        key: "restartAfterQuotaReset",
        extensionId: "pstdio.harness-claude-code",
        type: "boolean",
        scope: "device",
        default: false,
        title: "Restart after quota reset",
        description:
          "Resume conversations stopped by quota limits 15 seconds after the limits reset. Manual stops stay stopped.",
        value: false,
        source: "default",
      },
    ],
  },
};

const environmentQueries = new QueryClient({ defaultOptions: { queries: { staleTime: Number.POSITIVE_INFINITY } } });
environmentQueries.setQueryData(["extension-process-environment", "project-1", "acme.agent"], {
  extensionId: "acme.agent",
  projectId: "project-1",
  sourceIdentity: "source-1",
  requested: ["ANTHROPIC_API_KEY"],
  granted: [],
  stale: false,
});
// Without pstdio.processEnvironment, as in Loaded, the details show no environment access section.
export const EnvironmentAccessRequested: Story = {
  id: "projectsettings-extensiondetail--environment-access-requested",
  decorators: [
    (Story) => (
      <QueryClientProvider client={environmentQueries}>
        <Story />
      </QueryClientProvider>
    ),
  ],
  args: {
    projectId: "project-1",
    settings: [],
    automations: [],
    extension: {
      ...extension,
      extensionId: "acme.agent",
      displayName: "Agent",
      description: "Starts a coding agent with the provider key you allow.",
      processEnvironment: ["ANTHROPIC_API_KEY"],
    },
  },
};

export const ExportAboveDangerZone: Story = { args: { onExport: () => undefined } };
