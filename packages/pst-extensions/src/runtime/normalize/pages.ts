import type { PageContribution } from "@pstdio/sdk/extensions";
import type { LegacyPagePlaceholder } from "pst-api-contracts/extension-kernel";
import type { NormalizedExtension, RuntimePageMain } from "../../types/runtime";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator, RegistryIndex } from "./accumulator";
import { pageDeclarationSchema } from "./composition-declarations";
import { contributionArray, contributionRecordBase, uniqueContributions } from "./contribution-collection";
import { validateDeclaration } from "./declaration-diagnostic";
import { type LegacyPageInput, legacyPageView } from "./legacy-page-view";
import { normalizeNavigationAction } from "./navigation-action";
import { addPageDiagnostic } from "./page-validation";
import { normalizePlacementTab } from "./placement-tab";
import { normalizeContributionRef } from "./references";

const normalizeEmpty = (ext: NormalizedExtension, empty: LegacyPagePlaceholder) => {
  if (!("view" in empty)) return normalizeContributionRef(ext, empty);
  return {
    view: normalizeContributionRef(ext, empty.view),
    breadcrumb: empty.breadcrumb
      ? {
          ...empty.breadcrumb,
          menu: empty.breadcrumb.menu?.map((group) => ({
            ...group,
            rows: group.rows.map((row) => ({
              ...row,
              action: row.action ? normalizeNavigationAction(ext, row.action) : undefined,
            })),
          })),
        }
      : undefined,
  };
};

/** Reads the page's view. Installed extensions can still declare tabs, which become parts of one view. */
const normalizeMain = (input: LegacyPageInput, pageId: string): RuntimePageMain => {
  const { ext, page } = input;
  const { main } = page;
  if (main.kind === "group") return { kind: "group", default: normalizeContributionRef(ext, main.default) };
  const { view, tab } = legacyPageView(input);
  return {
    kind: "view",
    view: normalizeContributionRef(ext, view),
    tab: normalizePlacementTab({ ...input, id: `${pageId}.$main`, tab }),
    ...(page.resource && main.empty ? { empty: normalizeEmpty(ext, main.empty) } : {}),
    ...(main.kind === "view" && main.reuseViewForResources ? { reuseViewForResources: true } : {}),
  };
};

export const registerPages = (
  ext: NormalizedExtension,
  source: LoadedExtensionSource,
  runtime: Accumulator,
  index: RegistryIndex,
) => {
  const contributions = uniqueContributions({
    ext,
    source,
    runtime,
    kind: "page",
    contributions: contributionArray<PageContribution>(source.definition.pages),
  });
  for (const contribution of contributions) {
    if (!validateDeclaration({ ext, source, runtime, kind: "page", contribution, schema: pageDeclarationSchema }))
      continue;
    const base = contributionRecordBase(ext, source, "page", contribution.id);
    if (contribution.main.kind === "view" && contribution.resource && !contribution.parent)
      addPageDiagnostic(runtime, {
        code: "extension_page_main_invalid",
        fieldPath: `pages.${contribution.id}.parent`,
        message: "A page that shows a resource needs a parent page",
        record: base,
      });
    const { main: _main, slots: _slots, panels: _panels, regionSettings: _settings, ...page } = contribution;
    runtime.pages.push({
      ...base,
      contribution: {
        ...page,
        ref: normalizeContributionRef(ext, page.ref),
        ...(page.panelView ? { panelView: normalizeContributionRef(ext, page.panelView) } : {}),
        mode: normalizeContributionRef(ext, page.mode),
        ...(page.parent ? { parent: normalizeContributionRef(ext, page.parent) } : {}),
        ...(page.resource
          ? { resource: { kinds: page.resource.kinds.map((kind) => normalizeContributionRef(ext, kind)) } }
          : {}),
        main: normalizeMain({ ext, source, runtime, index, page: contribution }, base.id),
      },
    });
  }
};
