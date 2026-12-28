import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { AvailableExtensionDetail } from "./available-extension-detail";

import { DetailContext } from "./extensions-dialog-header";

const noop = () => undefined;
const metadata = {
  extensions: [
    {
      id: "pstdio.planner",
      name: "planner",
      displayName: "Project Planner",
      version: "0.7.0",
      sourcePath: "",
    },
  ],
  commands: [
    {
      id: "pstdio.planner.command.create-ticket",
      extensionId: "pstdio.planner",
      title: "Create ticket",
      cliPath: "pstdio.planner create-ticket",
    },
  ],
  menuContributions: [],
  commandPaletteContributions: [],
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
  skills: [
    {
      id: "pstdio.planner.skill.refine-ticket",
      localId: "refine-ticket",
      extensionId: "pstdio.planner",
      title: "Refine a ticket",
    },
  ],
  templates: [
    {
      id: "pstdio.planner.template.proposal",
      localId: "proposal",
      extensionId: "pstdio.planner",
      title: "Proposal",
    },
  ],
  templateTypes: [
    {
      id: "pstdio.planner.template-type.ticket",
      localId: "ticket",
      extensionId: "pstdio.planner",
      label: "Ticket",
      order: 10,
      commands: {
        list: "pstdio.planner.command.templates.list",
        read: "pstdio.planner.command.templates.read",
        save: "pstdio.planner.command.templates.save",
        delete: "pstdio.planner.command.templates.delete",
      },
    },
  ],
  diagnostics: [],
  publishedAt: "2026-12-03T10:00:00.000Z",
} as never;
const meta: CanvasMeta<typeof AvailableExtensionDetail> = {
  title: "Product/Settings/Extensions/Available extension",
  component: AvailableExtensionDetail,
  fullscreen: true,
  decorators: [
    (Frame, { args }) => (
      <DetailContext.Provider
        value={{ link: `https://example.com/projects/project-1/extensions/${args.extension.extensionId}` }}
      >
        <Frame />
      </DetailContext.Provider>
    ),
  ],
  args: {
    extension: {
      installName: "planner",
      extensionId: "pstdio.planner",
      icon: "Kanban",
      displayName: "Project Planner",
      description: "Plan and review tickets.",
      installed: false,
      origin: {
        kind: "git",
        url: "https://github.com/pufflyai/prompt-studio",
        path: "extensions/pstdio-planner",
        ref: "pstdio@0.28.0",
      },
      publisher: "pstdio",
      registry: { url: "https://base.prompt.studio/psx", extensionId: "pstdio.planner" },
    },
    metadata,
    loadingContributions: false,
    onInstall: noop,
  },
};
export default meta;
type Story = CanvasFrame<typeof AvailableExtensionDetail>;
export const Contributions: Story = {
  id: "projectsettings-availableextensiondetail--contributions",
};
export const RepositorySource: Story = {
  id: "projectsettings-availableextensiondetail--repository-source",
  // Repository sources have no registry release, so the info section omits Released.
  args: {
    extension: { ...meta.args!.extension!, registry: undefined },
    metadata: { ...(metadata as object), publishedAt: undefined } as never,
  },
};
export const Installing: Story = {
  id: "projectsettings-availableextensiondetail--installing",
  args: { action: { status: "running", label: "Installing" } },
};

export const LongIdentity: Story = {
  id: "projectsettings-availableextensiondetail--long-identity",
  args: { extension: { ...meta.args!.extension!, extensionId: `acme.${"extension-".repeat(40)}tools` } },
};
