import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { createWorkbench, type WorkbenchModuleContribution } from "../../../model/index";
import { frame, variants } from "../../example-frame";
import { ResourceTabsExample } from "../api/resource-tabs-example";
import { createHostTerminalWorkbench } from "../host-terminal-story";
import { createLayoutScopeExampleWorkbench } from "../layout-scope/module";
import { PageCompositionExample, PageReplacementExample } from "../page-composition/module";
import { createPreferenceSchemasExampleModule } from "../preferences/module";
import { createRegionMapModule } from "../region-map/module";
import { createSettingsModule } from "../settings/module";
import { createBreadcrumbWorkbench } from "./core/breadcrumbs";
import { createCommandWorkbench } from "./core/command-menu";
import { createEmptyWorkbench } from "./core/empty-workbench";
import { createModeContributionWorkbench } from "./core/mode-page";
import { createPlaceholderWorkbench } from "./core/placeholder";
import { createResourceWorkbench } from "./core/resource-panel";
import { createTreeWorkbench } from "./core/tree-renderer";
import { createViewsWorkbench } from "./core/views";
import { createExtensionPreview } from "./extension-preview";
import navigationLevelsExtension, { pantryPage } from "./extensions/navigation-levels-extension";
import pageExtension, { guidePage } from "./extensions/page-extension";
import resourceListExtension from "./extensions/resource-list-extension";
import { OnboardingFrame } from "./onboarding-frame";

const meta = {} satisfies CanvasMeta;

type Story = CanvasFrame<typeof meta>;
const createModuleWorkbench = (createModule: () => WorkbenchModuleContribution) => {
  const workbench = createWorkbench();
  workbench.registerModule(createModule());
  return workbench;
};
const EmptyWorkbenchState: Story = {
  id: "pstdio-workbench-guides-onboarding--empty-workbench",
  name: "0. Empty workbench",
  description: "The shell before any module contributes content.",
  render: () => <OnboardingFrame createWorkbench={createEmptyWorkbench} />,
};
const Placeholder: Story = {
  id: "pstdio-workbench-guides-onboarding--placeholder",
  name: "1. Placeholder",
  description: "A region placeholder supplies a useful empty state.",
  render: () => <OnboardingFrame createWorkbench={createPlaceholderWorkbench} />,
};
const Views: Story = {
  id: "pstdio-workbench-guides-onboarding--views",
  name: "2. Views",
  description: "A View defines reusable content. A placement puts it in Main.",
  render: () => <OnboardingFrame createWorkbench={createViewsWorkbench} />,
};
const FirstExtensionPage: Story = {
  id: "pstdio-workbench-guides-onboarding--first-extension-page",
  name: "3. First extension page",
  description: "Declare a native View, place it on a page, and expose the page in navigation.",
  render: () => <OnboardingFrame createWorkbench={() => createExtensionPreview(pageExtension, guidePage.id)} />,
};
const CommandAndMenu: Story = {
  id: "pstdio-workbench-guides-onboarding--command-and-menu",
  name: "4. Command and menu",
  description: "Global header commands open and close a panel.",
  render: () => <OnboardingFrame createWorkbench={createCommandWorkbench} />,
};
const TreeRendererState: Story = {
  id: "pstdio-workbench-guides-onboarding--tree-renderer",
  name: "5. Tree navigation",
  description: "Tree rows run commands across pinned header, scrolling content, and pinned footer.",
  render: () => <OnboardingFrame createWorkbench={createTreeWorkbench} />,
};
const ResourceBackedPanel: Story = {
  id: "pstdio-workbench-guides-onboarding--resource-backed-panel",
  name: "6. Resource-backed panel",
  description: "Open several guides through one resource placement, including its Add-panel action.",
  render: () => <OnboardingFrame createWorkbench={createResourceWorkbench} />,
};
const ModeContribution: Story = {
  id: "pstdio-workbench-guides-onboarding--mode-contribution",
  name: "7. Mode and page contributions",
  description: "Switch between a project, its ticket list, and a live session to see both owners.",
  render: () => <OnboardingFrame createWorkbench={createModeContributionWorkbench} />,
};
const PageComposition: Story = {
  id: "pstdio-workbench-guides-onboarding--page-composition",
  name: "8. Page composition",
  description: "Compare a full-height Side layout with a bottom Secondary layout.",
  render: () => <PageCompositionExample />,
};
const PageReplacement: Story = {
  id: "pstdio-workbench-guides-onboarding--page-replacement",
  name: "9. Page replacement",
  description: "Page navigation replaces the old content and panel geometry in one step.",
  render: () => <PageReplacementExample />,
};
const ResourceReuse: Story = {
  id: "pstdio-workbench-guides-onboarding--resource-reuse",
  name: "10. Resource tabs",
  description: "Pin documents to keep them, or let the next preview replace the unpinned tab.",
  render: () => <ResourceTabsExample />,
};
const Breadcrumbs: Story = {
  id: "pstdio-workbench-guides-onboarding--breadcrumbs",
  name: "11. Breadcrumbs",
  description: "A five-level trail lets each ancestor return to that location.",
  render: () => <OnboardingFrame createWorkbench={createBreadcrumbWorkbench} />,
};
const WorkbenchRegionsState: Story = {
  id: "pstdio-workbench-guides-onboarding--workbench-regions",
  name: "12. Workbench regions",
  render: () => <OnboardingFrame createWorkbench={() => createModuleWorkbench(createRegionMapModule)} />,
};
const Settings: Story = {
  id: "pstdio-workbench-guides-onboarding--settings",
  name: "13. Settings",
  render: () => <OnboardingFrame createWorkbench={() => createModuleWorkbench(createSettingsModule)} />,
};
const PreferenceSchemas: Story = {
  id: "pstdio-workbench-guides-onboarding--preference-schemas",
  name: "14. Preference schemas",
  render: () => <OnboardingFrame createWorkbench={() => createModuleWorkbench(createPreferenceSchemasExampleModule)} />,
};
const LayoutScopes: Story = {
  id: "pstdio-workbench-guides-onboarding--layout-scopes",
  name: "15. Layout scopes",
  render: () => <OnboardingFrame createWorkbench={createLayoutScopeExampleWorkbench} />,
};
const HostTerminal: Story = {
  id: "pstdio-workbench-guides-onboarding--host-terminal",
  name: "16. Host terminal",
  description: "Open as many scripted terminal tabs as needed from the launcher or Add panel.",
  render: () => <OnboardingFrame createWorkbench={createHostTerminalWorkbench} />,
};
const SidenavLevels: Story = {
  id: "pstdio-workbench-guides-onboarding--sidenav-levels",
  name: "17. Sidenav levels",
  description: "A page-owned navigation tree replaces the Sidenav body while header rows stay.",
  render: () => (
    <OnboardingFrame createWorkbench={() => createExtensionPreview(navigationLevelsExtension, pantryPage.id)} />
  ),
};

const ResourceListState: Story = {
  id: "pstdio-workbench-guides-onboarding--resource-list",
  name: "18. Resource list",
  description: "An extension supplies grouped resources with nested children through the public SDK.",
  render: () => <OnboardingFrame createWorkbench={() => createExtensionPreview(resourceListExtension, "resources")} />,
};

export default { title: "Product/Reference/Getting started" };

export const EmptyWorkbench = {
  name: "First extension",
  ...variants(meta, {
    "0. Empty workbench": EmptyWorkbenchState,
    "1. Placeholder": Placeholder,
    "2. Views": Views,
    "3. First extension page": FirstExtensionPage,
    "4. Command and menu": CommandAndMenu,
  }),
};

export const TreeRenderer = {
  name: "Navigation",
  ...variants(meta, {
    "5. Tree navigation": TreeRendererState,
    "6. Resource-backed panel": ResourceBackedPanel,
    "7. Mode and page contributions": ModeContribution,
    "8. Page composition": PageComposition,
    "9. Page replacement": PageReplacement,
    "10. Resource tabs": ResourceReuse,
    "11. Breadcrumbs": Breadcrumbs,
  }),
};

export const WorkbenchRegions = {
  name: "Shell and preferences",
  ...variants(meta, {
    "12. Workbench regions": WorkbenchRegionsState,
    "13. Settings": Settings,
    "14. Preference schemas": PreferenceSchemas,
    "15. Layout scopes": LayoutScopes,
    "16. Host terminal": HostTerminal,
    "17. Sidenav levels": SidenavLevels,
  }),
};

export const ResourceList = { name: "18. Resource list", ...frame(meta, ResourceListState) };
