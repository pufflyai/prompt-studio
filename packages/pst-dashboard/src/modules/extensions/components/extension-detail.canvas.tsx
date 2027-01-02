import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ProjectExtensionInstance } from "@pstdio/sdk/api";
import * as PageContentLayoutExamples from "../../../shared/components/page-content-layout.examples";
import { variants } from "../../../workbench/public/canvas";
import * as AvailableExtensionDetailExamples from "./available-extension-detail.examples";
import { ExtensionDetail } from "./extension-detail";
import * as ExtensionIconExamples from "./extension-icon.examples";
import { DetailContext } from "./extensions-dialog-header";
import { HarnessImportFields } from "./harness-import-fields";

const extension: ProjectExtensionInstance = {
  id: "planner-instance",
  projectId: "project-1",
  extensionId: "pstdio.planner",
  icon: "Kanban",
  installedExtensionId: "installed-planner",
  installName: "pstdio-planner",
  name: "pstdio-planner",
  displayName: "Project Planner",
  author: { kind: "publisher", publisher: "pstdio" },
  processEnvironment: ["PROJECT_TOOLS_PATH"],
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
const noop = () => {};
const metadata = {
  extensions: [],
  commands: [
    {
      id: "planner.createTicket",
      extensionId: "pstdio.planner",
      title: "Create ticket",
      cliPath: "pstdio.planner create-ticket",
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
const meta: CanvasMeta<typeof ExtensionDetail> = {
  component: ExtensionDetail,
  fullscreen: true,
  decorators: [
    (Frame, { args }) => (
      <DetailContext.Provider
        value={{
          link: `https://example.com/projects/project-1/extensions/${encodeURIComponent(args.extension.extensionId)}`,
        }}
      >
        <Frame />
      </DetailContext.Provider>
    ),
  ],
  args: {
    extension,
    metadata,
    diagnostics: [],
    onConfigure: noop,
    onToggle: noop,
    onReload: noop,
    onUpgrade: noop,
    onUninstall: noop,
  },
};

type Story = CanvasFrame<typeof ExtensionDetail>;
const HarnessUnavailable: Story = {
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
const LongHarnessReason: Story = {
  id: "projectsettings-extensiondetail--long-harness-reason",
  args: {
    ...HarnessUnavailable.args,
    unavailableHarnesses: HarnessUnavailable.args!.unavailableHarnesses!.map((harness) => ({
      ...harness,
      availability: { type: "NOT_FOUND", reason: `RemoteEndpoint/${"a".repeat(280)}` },
    })),
  },
};
const LoadedState: Story = {
  id: "projectsettings-extensiondetail--loaded",
};
const NoSettingsRegistered: Story = {
  args: { onConfigure: undefined },
};
// A local source is fixed where it lives, so the alert offers only Copy error.
const FailedToLoad: Story = {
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
const Disabled: Story = {
  id: "projectsettings-extensiondetail--disabled",
  args: {
    onConfigure: undefined,
    extension: { ...extension, enabled: false, status: "disabled" },
  },
};
// A second copy of an extension a project already runs stays off until someone picks it, so the
// source folder is the only thing that tells the two apart.
const ConflictingSourceFolder: Story = {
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
const LocalChangesWaiting: Story = {
  id: "projectsettings-extensiondetail--local-changes-waiting",
  args: {
    extension: { ...extension, updateAvailable: true },
  },
};
const UpgradeAvailableState: Story = {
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
const FailedCatalogExtension: Story = {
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
const IncompatibleApi: Story = {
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
const IncompatibleLocalSource: Story = {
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

// A registry release shows when its version was published. Folder sources, as in LoadedState, show no date.
const ManageInstallation: Story = {
  description:
    "Scope describes installation. Enabled for shows the current project alongside Author and Released. Open the overflow menu to configure or copy the link.",
  args: {
    onExport: noop,
    releasedAt: "2026-12-03T10:00:00.000Z",
    extension: {
      ...extension,
      scope: "global",
      visibility: "public",
      sourcePath: "~/.pstdio/extensions/pstdio.planner",
    },
    registry: { url: "https://base.prompt.studio/psx", extensionId: extension.extensionId },
  },
};

export default { title: "Product/Settings/Extensions/Details" };

export const Loaded = {
  name: "Extension status",
  fullscreen: true,
  ...variants(meta, {
    Loaded: LoadedState,
    "Harness unavailable": HarnessUnavailable,
    "Long harness reason": LongHarnessReason,
    "No settings registered": NoSettingsRegistered,
    "Failed to load": FailedToLoad,
    Disabled: Disabled,
  }),
};

export const UpgradeAvailable = {
  name: "Sources and upgrades",
  fullscreen: true,
  ...variants(meta, {
    "Upgrade available": UpgradeAvailableState,
    "Conflicting source folder": ConflictingSourceFolder,
    "Local changes waiting": LocalChangesWaiting,
    "Failed catalog extension": FailedCatalogExtension,
    "Incompatible api": IncompatibleApi,
    "Incompatible local source": IncompatibleLocalSource,
    "Manage installation": ManageInstallation,
  }),
};

export const Contributions = {
  name: "Available extension",
  fullscreen: true,
  ...variants(AvailableExtensionDetailExamples.default, {
    Contributions: AvailableExtensionDetailExamples.Contributions,
    "Repository source": AvailableExtensionDetailExamples.RepositorySource,
    Installing: AvailableExtensionDetailExamples.Installing,
    "Long identity": AvailableExtensionDetailExamples.LongIdentity,
  }),
};

export const Icon = {
  name: "Icon",
  ...variants(ExtensionIconExamples.default, {
    Default: ExtensionIconExamples.Default,
    "UI canvas": ExtensionIconExamples.UICanvas,
    "Custom svg": ExtensionIconExamples.CustomSvg,
  }),
};

export const FixedHeader = {
  name: "Page layout",
  ...variants(PageContentLayoutExamples.default, {
    "Fixed header": PageContentLayoutExamples.FixedHeader,
    "Nested extension": PageContentLayoutExamples.NestedExtension,
  }),
};

export const ImportSessions = {
  name: "Import sessions",
  render: () => (
    <HarnessImportFields
      name="Codex"
      sessions={[
        { agentSessionId: "local-session", title: "Investigate a failing build", updatedAt: "2026-09-10" },
        { agentSessionId: "second-session", title: "Plan the release", updatedAt: "2026-09-09" },
      ]}
      selected={["local-session", "second-session"]}
      onChange={noop}
      busy={false}
      onSubmit={noop}
    />
  ),
};
