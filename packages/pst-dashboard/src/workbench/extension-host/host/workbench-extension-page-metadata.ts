import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { contributionRefId } from "@pstdio/sdk/extensions";
import type { WorkbenchPageContribution } from "../../model";
import type { InternalWorkbenchExtensionMetadata } from "./internal-workbench-extension-metadata";

import type { WorkbenchExtensionTabMetadata } from "./workbench-extension-tab-presentation";
import { toWorkbenchPresentationSnapshot } from "./workbench-extension-tab-presentation";

type MetadataPage = WorkbenchExtensionMetadata["pages"][number];
type Region = "main" | "secondary" | "side";

// Installed extensions can still name the former Project bottom panel, or Main, which shows only pages.
export const resolveExtensionPanel = (mode: MetadataPage["mode"], region: Region) =>
  region === "secondary" && contributionRefId(mode) !== "project" ? "secondary" : "side";

export const resolveExtensionPanels = (mode: MetadataPage["mode"], regions?: readonly Region[]) =>
  regions && [...new Set(regions.map((region) => resolveExtensionPanel(mode, region)))];

interface PagePresentationInput {
  projectId?: string;
  createTab?(metadata: WorkbenchExtensionTabMetadata): WorkbenchPageContribution["tab"];
}
/** Loading an extension gives each of its pages one view. Only a page group has none. */
const pageMain = (page: MetadataPage, input: PagePresentationInput): Partial<WorkbenchPageContribution> => {
  const { main, extensionId } = page;
  if (main.kind === "group") return { defaultPage: main.default };
  if (main.kind !== "view") return {};
  const { view, empty, tab, reuseViewForResources } = main;
  return {
    view,
    reuseViewForResources,
    empty:
      empty && "view" in empty
        ? {
            view: empty.view,
            breadcrumb:
              empty.breadcrumb && toWorkbenchPresentationSnapshot(empty.breadcrumb, extensionId, input.projectId),
          }
        : empty,
    tab: tab && input.createTab?.({ ...tab, extensionId, placementId: `${page.id}.$main` }),
  };
};
export const toInternalWorkbenchPages = (
  metadata: WorkbenchExtensionMetadata,
  input: PagePresentationInput = {},
): InternalWorkbenchExtensionMetadata["pages"] =>
  metadata.pages.map((page) => ({
    id: page.id,
    ref: { extensionId: page.extensionId, kind: "page", id: page.localId },
    title: page.title,
    path: page.path,
    document: page.document,
    params: page.params,
    modeId: contributionRefId(page.mode),
    resource: page.resource,
    panelView: page.panelView,
    ...pageMain(page, input),
    ...(page.icon ? { icon: page.icon } : {}),
    ...(page.parent ? { parentId: contributionRefId(page.parent) } : {}),
  }));
