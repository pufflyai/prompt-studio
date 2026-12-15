import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type {
  ExtensionDiagnostic,
  ProjectExtensionInstance,
  WorkbenchExtensionAutomationRecord,
} from "@pstdio/sdk/api";
import type { AgentInfo } from "pstdio-api-contracts";
import { useState } from "react";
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
    id: "pstdio-planner.stuck-work-sweep",
    localId: "stuck-work-sweep",
    extensionId: "pstdio.planner",
    extensionInstanceId: "planner-instance",
    title: "Sweep stuck work",
    cron: "*/30 * * * *",
    commandId: "pstdio-planner.sweep",
    enabled: false,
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
const meta: CanvasMeta<typeof ExtensionsPanelView> = {
  title: "Product/Settings/Extensions/Manage extensions",
  component: ExtensionsPanelView,
  description:
    "Search all tools by name. Author and scope remain row details. Open a tool and use its breadcrumb to return to Extensions.",
  fullscreen: true,
  args: { onUpgrade: noop, onDropFolder: noop },
};
export default meta;
type Story = CanvasFrame<typeof ExtensionsPanelView>;
export const Populated: Story = {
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
    automations,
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
export const HarnessUnavailable: Story = {
  id: "projectsettings-extensionspanel--harness-unavailable",
  args: {
    extensions: [remote],
    marketplace: [],
    diagnostics: [],
    automations: [],
    harnesses: [{ id: remoteAgent.id, localId: "helper", extensionId: remote.extensionId }],
    agents: [remoteAgent],
  },
};
export const HarnessCheckUnknown: Story = {
  id: "projectsettings-extensionspanel--harness-check-unknown",
  args: { ...HarnessUnavailable.args, agents: undefined },
};
export const HarnessAndExtensionIssues: Story = {
  id: "projectsettings-extensionspanel--harness-and-extension-issues",
  args: {
    ...HarnessUnavailable.args,
    diagnostics: [{ ...diagnostics[0]!, extensionId: remote.extensionId }],
  },
};
export const LongHarnessReason: Story = {
  id: "projectsettings-extensionspanel--long-harness-reason",
  args: {
    ...HarnessUnavailable.args,
    agents: [{ ...remoteAgent, availability: { type: "NOT_FOUND", reason: `RemoteEndpoint/${"a".repeat(280)}` } }],
  },
};
export const HarnessDisabled: Story = {
  id: "projectsettings-extensionspanel--harness-disabled",
  args: { ...HarnessUnavailable.args, extensions: [{ ...remote, enabled: false, status: "disabled" }] },
};
export const Empty: Story = {
  id: "projectsettings-extensionspanel--empty",
  args: {
    extensions: [],
    marketplace,
    diagnostics: [],
    automations: [],
  },
};
export const Mutating: Story = {
  id: "projectsettings-extensionspanel--mutating",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    actionStates: { "planner-instance": { operation: "toggle", status: "running", label: "Updating Project Planner" } },
  },
};
export const InstallingMultipleAvailableExtensions: Story = {
  id: "projectsettings-extensionspanel--installing-multiple-available-extensions",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    actionStates: {
      "marketplace:notes": { status: "running", label: "Installing" },
      "marketplace:pstdio-planner": { status: "running", label: "Installing" },
    },
  },
};
export const HealthPopoverOpen: Story = {
  id: "projectsettings-extensionspanel--health-popover-open",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics,
    automations,
  },
};
// A catalog extension that fails to load can take a newer release, so the popover offers Upgrade.
export const FailedCatalogExtension: Story = {
  id: "projectsettings-extensionspanel--failed-catalog-extension",
  args: {
    extensions: [{ ...failedExtension, canUpgrade: true }],
    marketplace,
    diagnostics: [],
    automations: [],
  },
};
// A local source is fixed where it lives, so the popover offers Copy error only.
export const FailedLocalExtension: Story = {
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
    automations: [],
  },
};
// Each row that can take a newer release shows an upgrade button, and the header offers one action
// for all of them.
export const UpgradesAvailable: Story = {
  id: "projectsettings-extensionspanel--upgrades-available",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    onUpgradeAll: noop,
  },
};
export const UpgradingOneExtension: Story = {
  id: "projectsettings-extensionspanel--upgrading-one-extension",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    actionStates: {
      "planner-instance": { status: "running", label: "Upgrading Project Planner" },
    },
  },
};
// Two installs can run at once; each active row identifies the extension and elapsed time.
export const UpgradingAll: Story = {
  id: "projectsettings-extensionspanel--upgrading-all",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    batch: { ids: ["pstdio-planner", "extension-lab"], running: true, completed: 0, failed: 0, reviewRequired: 0 },
    actionStates: {
      "planner-instance": { status: "running", label: "Upgrading Project Planner" },
      "lab-instance": { status: "running", label: "Upgrading Extension Lab" },
    },
  },
};
// No row can take a newer release, so there are no row upgrade buttons and no Upgrade all.
export const NothingToUpgrade: Story = {
  id: "projectsettings-extensionspanel--nothing-to-upgrade",
  args: {
    extensions: installedExtensions.map((extension) => ({ ...extension, canUpgrade: false })),
    marketplace,
    diagnostics: [],
    automations,
  },
};
export const AddingLocalFolder: Story = {
  id: "projectsettings-extensionspanel--adding-local-folder",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    actionStates: { $folder: { status: "running", label: "Adding my-extension…" } },
  },
};
// A copy that follows a shared OneDrive folder shows Shared folder instead of its author, and its folder's
// edits arrive through Upgrade.
export const LinkedSharedFolder: Story = {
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
    automations,
    onChooseFolder: noop,
  },
};
export const LinkingSharedFolder: Story = {
  id: "projectsettings-extensionspanel--linking-shared-folder",
  args: {
    extensions: installedExtensions,
    marketplace,
    diagnostics: [],
    automations,
    onChooseFolder: noop,
    actionStates: { $folder: { status: "running", label: "Linking team-tool…" } },
  },
};

export const LongIdentities: Story = {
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
    automations: [],
  },
};

export const InteractiveAutomations = () => {
  const [extensions, setExtensions] = useState(installedExtensions);
  const [schedules, setSchedules] = useState(automations);
  return (
    <ExtensionsPanelView
      extensions={extensions}
      marketplace={marketplace}
      diagnostics={diagnostics}
      automations={schedules}
      onToggle={(extension, enabled) =>
        setExtensions((current) => current.map((entry) => (entry.id === extension.id ? { ...entry, enabled } : entry)))
      }
      onToggleAutomation={async (_extension, automation, enabled) =>
        setSchedules((current) => current.map((entry) => (entry.id === automation.id ? { ...entry, enabled } : entry)))
      }
    />
  );
};

export const AutomationSaving: Story = {
  args: { ...Populated.args, togglingAutomation: true },
};

export const VersionLabels: Story = {
  args: {
    ...Populated.args,
    extensions: [
      installedExtensions[0]!,
      { ...installedExtensions[1]!, version: "1.2.3-beta.1" },
      { ...installedExtensions[2]!, version: undefined },
    ],
  },
};
