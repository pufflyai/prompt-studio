import {
  contributionRefId,
  type PageContribution,
  type PlacementContribution,
  type PlacementPresentation,
  type ViewContribution,
  type ViewRef,
} from "@pstdio/sdk/extensions";
import { type PageSlotItem, pagePlaceholderView } from "pst-api-contracts/extension-kernel";
import type { NormalizedExtension } from "../../types/runtime";
import type { LoadedExtensionSource } from "../loader";
import type { Accumulator, RegistryIndex } from "./accumulator";
import { contributionArray, contributionRecordBase } from "./contribution-collection";
import { addPageDiagnostic } from "./page-validation";
import { normalizeContributionRef } from "./references";
import { registerView } from "./ui-model";

export interface LegacyPageInput {
  ext: NormalizedExtension;
  source: LoadedExtensionSource;
  runtime: Accumulator;
  index: RegistryIndex;
  page: PageContribution;
}
interface Section {
  id: string;
  view: ViewRef;
  tab?: PlacementPresentation["tab"];
}

/** The view an item can show on its page. A page shows one resource, so items for other kinds have no content there. */
const itemView = ({ ext, page }: LegacyPageInput, item: PageSlotItem | PlacementContribution["item"]) => {
  if (item.kind === "view") return item.view;
  const routed = page.resource?.kinds.map((kind) => contributionRefId(normalizeContributionRef(ext, kind))) ?? [];
  const shown = item.binding.kinds.some((kind) =>
    routed.includes(contributionRefId(normalizeContributionRef(ext, kind))),
  );
  return shown ? item.binding.view : undefined;
};

const sectionsOf = (input: LegacyPageInput, slots: PageContribution["slots"]) => {
  const sections = new Map<string, Section>();
  for (const { id, item, tab } of [...slots].sort((left, right) => (left.order ?? 0) - (right.order ?? 0))) {
    const view = itemView(input, item);
    if (view && !sections.has(id)) sections.set(id, { id, view, tab });
  }
  return [...sections.values()];
};

/** The extension's own declaration of a view. One that failed its checks was reported and is not registered. */
const declaredView = ({ ext, source, runtime }: LegacyPageInput, ref: ViewRef) => {
  const id = contributionRefId(normalizeContributionRef(ext, ref));
  if (
    !runtime.views.some(
      ({ extensionId, contribution }) => extensionId === ext.id && contributionRefId(contribution.ref) === id,
    )
  )
    return;
  return contributionArray<ViewContribution>(source.definition.views).find((view) => view.id === ref.id);
};

/** What stood in the first tab of Main without being one of its slots. */
const leadingSection = (input: LegacyPageInput): Section[] => {
  const { ext, source, runtime, page } = input;
  const { main, slots } = page;
  // Links name slots, so a slot keeps its id.
  const freeId = (id: string) => (slots.some((slot) => slot.id === id) ? `${id}-page` : id);
  if (main.kind === "view") return [{ id: freeId("main"), view: main.view, tab: main.tab }];
  if (main.kind !== "panels" || !main.landing || typeof main.landing === "string") return [];
  const { id } = main.landing;
  const valid = runtime.placements.some(({ extensionId, localId }) => extensionId === ext.id && localId === id);
  const landing = valid
    ? contributionArray<PlacementContribution>(source.definition.placements).find((placement) => placement.id === id)
    : undefined;
  const view = landing && itemView(input, landing.item);
  return view ? [{ id: freeId(id), view, tab: landing.tab }] : [];
};

const landingId = ({ main, slots }: PageContribution, sections: readonly Section[]) => {
  const inMain = slots.filter((slot) => slot.region === "main");
  const presence = (id: string) => {
    const item = inMain.find((slot) => slot.id === id)?.item;
    return item?.kind === "view" ? item.presence : undefined;
  };
  const named = main.kind === "panels" && typeof main.landing === "string" ? main.landing : undefined;
  const landing =
    sections.find(({ id }) => id === named) ??
    (main.kind === "panels" && !main.landing ? sections.find(({ id }) => presence(id) === "fixed") : undefined) ??
    sections.find(({ id }) => presence(id) !== "closed");
  return landing?.id;
};

/** Menus name their view, so a page's own copy of that view needs its own menus. */
const copyMenus = ({ ext, runtime, page }: LegacyPageInput, from: ViewRef, to: ViewRef) => {
  const owner = contributionRefId(normalizeContributionRef(ext, from));
  const menus = runtime.viewMenus.filter((menu) => contributionRefId(menu.contribution.owner) === owner);
  for (const menu of menus)
    runtime.viewMenus.push({
      ...menu,
      id: `${menu.id}.${page.id}`,
      contribution: { ...menu.contribution, owner: normalizeContributionRef(ext, to) },
    });
};

/** The extension can already have a view with the name that this page's view would get. */
const freeViewId = ({ source, page }: LegacyPageInput) => {
  const taken = new Set(contributionArray<ViewContribution>(source.definition.views).map(({ id }) => id));
  let id = `${page.id}.page-view`;
  while (taken.has(id)) id = `${id}-page`;
  return id;
};

/** Turns a page's tabs into one view: those of Main become its sections, the others panels at its right side. */
export const legacyPageView = (input: LegacyPageInput) => {
  const { ext, source, runtime, index, page } = input;
  const { main, slots } = page;
  const sections = [
    ...leadingSection(input),
    ...sectionsOf(
      input,
      slots.filter((slot) => slot.region === "main"),
    ),
  ];
  const empty = main.kind === "group" ? undefined : pagePlaceholderView(main.empty);
  if (!sections.length && empty) sections.push({ id: "main", view: empty });

  const beside = slots.filter((slot) => slot.region !== "main");
  // One panel fits at the right side, and the page opens this one for the item that was chosen.
  const follows = beside.some((slot) => slot.openOn);
  const panels = sectionsOf(input, beside).flatMap(({ id, view }) => {
    if (!declaredView(input, view)) {
      addPageDiagnostic(runtime, {
        code: "extension_page_panel_invalid",
        fieldPath: `pages.${page.id}.slots.${id}`,
        failedReference: view.id,
        message: `Page "${page.id}" cannot show view "${view.id}" in panel "${id}". It must be a valid view of the same extension.`,
        record: contributionRecordBase(ext, source, "page", page.id),
      });
      return [];
    }
    const slot = beside.find((slot) => slot.id === id);
    const opened = slot?.item.kind === "view" && slot.item.presence !== "closed";
    const defaultOpen = follows ? Boolean(slot?.openOn) : opened;
    return [{ kind: "panel" as const, id, view, side: "right" as const, defaultOpen }];
  });
  const only = sections.length === 1 ? sections[0] : undefined;
  const tab = main.kind === "view" ? main.tab : only?.tab;
  const single = only && declaredView(input, only.view);
  // A view of another extension cannot hold this page's panels.
  if (only && (!single || !panels.length)) return { view: only.view, tab };

  const ref = { kind: "view" as const, id: freeViewId(input) };
  const base: Pick<ViewContribution, "title" | "icon" | "body" | "content"> = single ?? {
    title: page.title,
    icon: page.icon,
    body: {
      kind: "tabs",
      default: landingId(page, sections),
      tabs: sections.map(({ id, view }) => {
        const shown = declaredView(input, view);
        return { id, title: shown?.title ?? id, icon: shown?.icon, view };
      }),
    },
  };
  registerView(ext, source, runtime, index, {
    ...base,
    id: ref.id,
    ref,
    content: [...(base.content ?? [{ kind: "body" as const }]), ...panels],
  });
  if (single) copyMenus(input, single.ref, ref);
  return { view: ref, tab };
};
