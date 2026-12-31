import { Button, CloseButton } from "@chakra-ui/react";
import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ExtensionDiagnostic, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { ScopedDialog as Dialog } from "@pstdio/ui";
import type { AgentInfo } from "pst-api-contracts";
import { type ReactNode, useState } from "react";
import { frame, variants } from "../../../workbench/public/canvas";
import { ExtensionsPanelView } from "./extensions-panel-view";

const installedExtensions: ProjectExtensionInstance[] = [
  {
    id: "planner-instance",
    projectId: "project-1",
    extensionId: "pstdio.planner",
    icon: "Kanban",
    installedExtensionId: "installed-planner",
    installName: "pstdio-planner",
    name: "pstdio-planner",
    displayName: "Project Planner",
    version: "0.4.2",
    description: "Plan and track tickets across workspaces.",
    sourcePath: "/repo/.pstdio/extensions/pstdio-planner",
    author: { kind: "publisher", publisher: "pstdio" },
    scope: "repo",
    ownership: "mine",
    visibility: "public",
    status: "loaded",
    lastLoadedAt: "2026-08-04T09:14:00.000Z",
    enabled: true,
    config: {},
    canUpgrade: true,
    updateAvailable: false,
  },
  {
    id: "issue-tracker-instance",
    projectId: "project-1",
    extensionId: "acme.issue-tracker",
    icon: "CircleDot",
    installedExtensionId: "installed-issue-tracker",
    installName: "issue-tracker",
    name: "issue-tracker",
    displayName: "Acme Issue Tracker",
    version: "1.0.0",
    description: "Issue data and command surface.",
    sourcePath: "/home/user/.pstdio/extensions/issue-tracker",
    author: { kind: "self" },
    scope: "global",
    ownership: "mine",
    visibility: "unknown",
    status: "error",
    lastLoadedAt: "2026-08-04T08:02:00.000Z",
    lastError: {
      code: "extension_import_failed",
      message: "Cannot find module './features/loops/index.js' — imported from extension.js.",
    },
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
  },
  {
    id: "lab-instance",
    projectId: "project-1",
    extensionId: "pstdio.extension-lab",
    icon: "FlaskConical",
    installedExtensionId: "installed-lab",
    installName: "extension-lab",
    name: "extension-lab",
    displayName: "Extension Lab",
    version: "0.1.0",
    description: "Demo and experimental commands.",
    sourcePath: "/home/user/.pstdio/extensions/extension-lab",
    author: { kind: "publisher", publisher: "pstdio" },
    scope: "global",
    ownership: "unknown",
    visibility: "public",
    status: "disabled",
    enabled: false,
    config: {},
    canUpgrade: true,
    updateAvailable: false,
  },
  {
    id: "notes-instance",
    projectId: "project-1",
    extensionId: "personal.notes",
    installedExtensionId: "installed-notes",
    installName: "notes",
    name: "notes",
    displayName: "My Notes",
    description: "Project notes and scratchpads.",
    icon: "Notebook",
    sourcePath: "/repo/.pstdio/extensions/notes",
    author: { kind: "self" },
    scope: "repo",
    status: "loaded",
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
  },
  {
    id: "skills-instance",
    projectId: "project-1",
    extensionId: "pstdio.skills",
    installedExtensionId: "installed-skills",
    installName: "pstdio-skills",
    name: "pstdio-skills",
    displayName: "Skills",
    description: "Reusable instructions across projects.",
    icon: "Sparkles",
    sourcePath: "/home/user/.pstdio/extensions/pstdio-skills",
    author: { kind: "publisher", publisher: "pstdio" },
    scope: "global",
    status: "loaded",
    enabled: true,
    config: {},
    canUpgrade: false,
    updateAvailable: false,
  },
];
const diagnostics: ExtensionDiagnostic[] = [
  {
    code: "stale-template",
    severity: "warning",
    message: "A note template needs an update.",
    extensionId: "personal.notes",
    sourcePath: "templates/note.md",
  },
  {
    code: "stale-template",
    severity: "warning",
    message: "Bundled template is older than the installed copy.",
    extensionId: "pstdio.planner",
    sourcePath: "templates/ticket.md",
  },
];
const marketplace = [
  {
    installName: "notes",
    extensionId: "pstdio.notes",
    author: { kind: "publisher" as const, publisher: "pstdio" },
    icon: "NotebookPen",
    displayName: "Notes",
    description: "Write and organize project notes.",
    installed: false,
    origin: {
      kind: "git" as const,
      url: "https://github.com/pufflyai/prompt-studio",
      path: "extensions/pstdio-notes",
      ref: "pstdio@0.28.0",
    },
    publisher: "pufflyai",
  },
  {
    installName: "pstdio-planner",
    extensionId: "pstdio.planner",
    icon: "Kanban",
    displayName: "Project Planner",
    description: "Tickets, managed attempts, reviews, and templates.",
    installed: false,
    origin: {
      kind: "git" as const,
      url: "https://github.com/pufflyai/prompt-studio",
      path: "extensions/pstdio-planner",
      ref: "pstdio@0.28.0",
    },
    publisher: "pufflyai",
  },
];
const noop = () => {};
const failedExtension = installedExtensions[1]!;
const ExtensionsPreview = ({ children }: { children: ReactNode }) => {
  const [open, setOpen] = useState(true);
  return (
    <Dialog.Root open={open} onOpenChange={({ open }) => setOpen(open)} size="xl" scrollBehavior="inside">
      <Dialog.Trigger asChild>
        <Button>Extensions</Button>
      </Dialog.Trigger>
      <Dialog.Backdrop />
      <Dialog.Positioner>
        <Dialog.Content aria-label="Extensions" w="94vw" maxW="5xl" h="88dvh" overflow="hidden">
          {children}
          <Dialog.CloseTrigger asChild>
            <CloseButton position="absolute" top="2" right="2" size="sm" aria-label="Close Extensions" />
          </Dialog.CloseTrigger>
        </Dialog.Content>
      </Dialog.Positioner>
    </Dialog.Root>
  );
};
const meta: CanvasMeta<typeof ExtensionsPanelView> = {
  component: ExtensionsPanelView,
  decorators: [
    (Frame) => (
      <ExtensionsPreview>
        <Frame />
      </ExtensionsPreview>
    ),
  ],
  description: "Search tools in a dialog above the current project. Close it with Escape or the close button.",
  fullscreen: true,
  args: { onUpgrade: noop, onDropFolder: noop, installMenu: { onFolder: noop, onGitHub: noop } },
};

type Story = CanvasFrame<typeof ExtensionsPanelView>;
const PopulatedState: Story = {
  id: "projectsettings-extensionspanel--populated",
  description: "The list and search show individual extensions even when the inventory also contains packs.",
  args: {
    extensions: [
      ...installedExtensions,
      {
        ...installedExtensions[0]!,
        id: "planning-instance",
        installedExtensionId: "installed-planning",
        extensionId: "pstdio.planning",
        name: "planning",
        installName: "planning",
        displayName: "Planning",
        description: "Plan projects and take notes.",
        icon: "Package",
        sourcePath: "/repo/.pstdio/extensions/planning",
        extensionPack: ["pstdio.planner", "personal.notes"],
      },
    ],
    marketplace: [
      ...marketplace,
      {
        ...marketplace[0]!,
        extensionId: "pstdio.code",
        installName: "code",
        displayName: "Code",
        description: "Tools for building software.",
        icon: "Package",
        extensionPack: ["pstdio.workspaces", "pstdio.planner"],
      },
    ],
    diagnostics,
  },
};
const remote = {
  ...installedExtensions[0]!,
  extensionId: "example.remote",
  displayName: "Remote helper",
  canUpgrade: false,
};
const remoteAgent: AgentInfo = {
  id: "arbitrary-remote-provider-id",
  name: "Remote helper",
  supportsModels: false,
  capabilities: [],
  availability: { type: "NOT_FOUND", reason: "Connect a machine in this extension's settings." },
};
const HarnessUnavailableState: Story = {
  id: "projectsettings-extensionspanel--harness-unavailable",
  args: {
    extensions: [remote],
    marketplace: [],
    diagnostics: [],
    harnesses: [{ id: remoteAgent.id, localId: "helper", extensionId: remote.extensionId }],
    agents: [remoteAgent],
  },
};
const HarnessCheckUnknown: Story = {
  id: "projectsettings-extensionspanel--harness-check-unknown",
  args: { ...HarnessUnavailableState.args, agents: undefined },
};
const HarnessAndExtensionIssues: Story = {
  id: "projectsettings-extensionspanel--harness-and-extension-issues",
  args: {
    ...HarnessUnavailableState.args,
    diagnostics: [{ ...diagnostics[0]!, extensionId: remote.extensionId }],
  },
};
const LongHarnessReasonState: Story = {
  id: "projectsettings-extensionspanel--long-harness-reason",
  args: {
    ...HarnessUnavailableState.args,
    agents: [{ ...remoteAgent, availability: { type: "NOT_FOUND", reason: `RemoteEndpoint/${"a".repeat(280)}` } }],
  },
};
const HarnessDisabled: Story = {
  id: "projectsettings-extensionspanel--harness-disabled",
  args: { ...HarnessUnavailableState.args, extensions: [{ ...remote, enabled: false, status: "disabled" }] },
};
const Empty: Story = {
  id: "projectsettings-extensionspanel--empty",
  args: {
    extensions: [],
    marketplace,
    diagnostics: [],
  },
};
const Mutating: Story = {
  id: "projectsettings-extensionspanel--mutating",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    actionStates: { "planner-instance": { operation: "toggle", status: "running", label: "Updating Project Planner" } },
  },
};
const InstallingMultipleAvailableExtensions: Story = {
  id: "projectsettings-extensionspanel--installing-multiple-available-extensions",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    actionStates: {
      "marketplace:notes": { status: "running", label: "Installing" },
      "marketplace:pstdio-planner": { status: "running", label: "Installing" },
    },
  },
};
const HealthPopoverOpen: Story = {
  id: "projectsettings-extensionspanel--health-popover-open",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics,
  },
};
// A catalog extension that fails to load can take a newer release, so the popover offers Upgrade.
const FailedCatalogExtensionState: Story = {
  id: "projectsettings-extensionspanel--failed-catalog-extension",
  args: {
    extensions: [{ ...failedExtension, canUpgrade: true }],
    marketplace,
    diagnostics: [],
  },
};
// A local source is fixed where it lives, so the popover offers Copy error only.
const FailedLocalExtensionState: Story = {
  id: "projectsettings-extensionspanel--failed-local-extension",
  args: {
    extensions: [
      {
        ...failedExtension,
        author: { kind: "self" },
        scope: "repo",
        sourcePath: "/repo/.pstdio/extensions/issue-tracker",
        canUpgrade: false,
      },
    ],
    marketplace,
    diagnostics: [],
  },
};
// Bundler errors repeat for every view and can run to hundreds of lines. The message scrolls inside
// the popover, so the title and Copy error stay in reach.
const FailedWithLongErrorState: Story = {
  id: "projectsettings-extensionspanel--failed-with-long-error",
  args: {
    extensions: [
      {
        ...failedExtension,
        lastError: {
          code: "extension_webview_build_failed",
          message: [
            "board-nav",
            "board-inspector",
            "triage-nav",
            "triage-inspector",
            "reports-nav",
            "reports-inspector",
          ]
            .map((view) =>
              [
                `acme.issue-tracker.view.${view} (/home/user/projects/issue-tracker/.pstdio/extensions/issue-tracker): Extension webviews cannot activate:`,
                `1 | export * from "/home/user/projects/issue-tracker/.pstdio/extensions/issue-tracker/src/views/${view}.tsx";`,
                "                  ^",
                `error: Could not resolve: "/home/user/projects/issue-tracker/.pstdio/extensions/issue-tracker/src/views/${view}.tsx"`,
                "    at /home/user/.pstdio/cache/prepared-webviews/batch-8f30fec1-0da3-4fc3-a4e1-15ae905d202c/entry-0.ts:1:15",
              ].join("\n"),
            )
            .join("\n"),
        },
        canUpgrade: true,
      },
    ],
    marketplace,
    diagnostics: [],
  },
};
// Each row that can take a newer release shows an upgrade button, and the header offers one action
// for all of them.
const UpgradesAvailableState: Story = {
  id: "projectsettings-extensionspanel--upgrades-available",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    onUpgradeAll: noop,
  },
};
const UpgradingOneExtension: Story = {
  id: "projectsettings-extensionspanel--upgrading-one-extension",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    actionStates: {
      "planner-instance": { status: "running", label: "Upgrading Project Planner" },
    },
  },
};
// Two installs can run at once; each active row identifies the extension and elapsed time.
const UpgradingAll: Story = {
  id: "projectsettings-extensionspanel--upgrading-all",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    batch: { ids: ["pstdio-planner", "extension-lab"], running: true, completed: 0, failed: 0, reviewRequired: 0 },
    actionStates: {
      "planner-instance": { status: "running", label: "Upgrading Project Planner" },
      "lab-instance": { status: "running", label: "Upgrading Extension Lab" },
    },
  },
};
// No row can take a newer release, so there are no row upgrade buttons and no Upgrade all.
const NothingToUpgrade: Story = {
  id: "projectsettings-extensionspanel--nothing-to-upgrade",
  args: {
    extensions: installedExtensions.map((extension) => ({ ...extension, canUpgrade: false })),
    marketplace,
    diagnostics: [],
  },
};
const AddingLocalFolderState: Story = {
  id: "projectsettings-extensionspanel--adding-local-folder",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    actionStates: { $folder: { status: "running", label: "Adding my-extension…" } },
  },
};
// A copy that follows a shared OneDrive folder shows Shared folder instead of its author, and its folder's
// edits arrive through Upgrade.
const LinkedSharedFolder: Story = {
  id: "projectsettings-extensionspanel--linked-shared-folder",
  args: {
    extensions: [
      ...installedExtensions.map((extension) => ({ ...extension, canUpgrade: false })),
      {
        ...installedExtensions[0],
        id: "team-tool-instance",
        extensionId: "onefin.team-tool",
        installedExtensionId: "installed-team-tool",
        installName: "team-tool",
        name: "team-tool",
        displayName: "Team tool",
        description: "Shared by the Onefin team through OneDrive.",
        linkedFolder: "/Users/sam/Library/CloudStorage/OneDrive-Onefin/Extensions/team-tool",
        canUpgrade: true,
      },
    ],
    marketplace,
    diagnostics: [],
  },
};
const LinkingSharedFolder: Story = {
  id: "projectsettings-extensionspanel--linking-shared-folder",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    actionStates: { $folder: { status: "running", label: "Linking team-tool…" } },
  },
};

const LongIdentities: Story = {
  id: "projectsettings-extensionspanel--long-identities",
  args: {
    extensions: installedExtensions.map((extension) => ({
      ...extension,
      extensionId: `acme.${"extension-".repeat(40)}tools`,
    })),
    marketplace: marketplace.map((extension) => ({
      ...extension,
      extensionId: `acme.${"extension-".repeat(40)}tools`,
    })),
    diagnostics: [],
  },
};

const VersionLabels: Story = {
  args: {
    ...PopulatedState.args,
    extensions: [
      installedExtensions[0]!,
      { ...installedExtensions[1]!, version: "1.2.3-beta.1" },
      { ...installedExtensions[2]!, version: undefined },
    ],
  },
};

export default { title: "Product/Settings/Extensions/Manage extensions" };

export const Populated = {
  name: "Installed extensions",
  fullscreen: true,
  ...variants(meta, {
    Populated: PopulatedState,
    Empty: Empty,
    Mutating: Mutating,
    "Installing multiple available extensions": InstallingMultipleAvailableExtensions,
    "Health popover open": HealthPopoverOpen,
    "Long identities": LongIdentities,
    "Version labels": VersionLabels,
  }),
};

export const HarnessUnavailable = {
  name: "Harness status",
  fullscreen: true,
  ...variants(meta, {
    "Harness unavailable": HarnessUnavailableState,
    "Harness check unknown": HarnessCheckUnknown,
    "Harness and extension issues": HarnessAndExtensionIssues,
    "Harness disabled": HarnessDisabled,
  }),
};

export const UpgradesAvailable = {
  name: "Upgrades",
  fullscreen: true,
  ...variants(meta, {
    "Upgrades available": UpgradesAvailableState,
    "Upgrading one extension": UpgradingOneExtension,
    "Upgrading all": UpgradingAll,
    "Nothing to upgrade": NothingToUpgrade,
  }),
};

export const AddingLocalFolder = {
  name: "Local folders",
  fullscreen: true,
  ...variants(meta, {
    "Adding local folder": AddingLocalFolderState,
    "Linked shared folder": LinkedSharedFolder,
    "Linking shared folder": LinkingSharedFolder,
  }),
};

export const FailedCatalogExtension = {
  name: "Catalog error",
  fullscreen: true,
  ...frame(meta, FailedCatalogExtensionState),
};

export const LongHarnessReason = {
  name: "Long harness reason",
  fullscreen: true,
  ...frame(meta, LongHarnessReasonState),
};

export const FailedLocalExtension = {
  name: "Failed local extension",
  fullscreen: true,
  ...frame(meta, FailedLocalExtensionState),
};

export const FailedWithLongError = {
  name: "Failed with long error",
  fullscreen: true,
  ...frame(meta, FailedWithLongErrorState),
};
