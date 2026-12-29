import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { contributionRefId, type PlacementItem, type ResourceBinding } from "@pstdio/sdk/extensions";
import type { LegacyPagePlaceholder, PageSlotItem } from "pst-api-contracts/extension-kernel";
import type { ExtensionRuntime, RuntimePageMain, RuntimePageSlot, RuntimePlacementTab } from "../../types/runtime";
import { normalizedRef, normalizeTarget, refreshEventIds } from "./workbench-extension-metadata-normalizers";

type PlacementRecord = WorkbenchExtensionMetadata["placements"][number];
type SlotRecord = WorkbenchExtensionMetadata["pages"][number]["slots"][number];
const bindingRecord = (binding: ResourceBinding, extensionId: string) => ({
  kinds: binding.kinds.map((kind) => normalizedRef(kind, extensionId)),
  view: normalizedRef(binding.view, extensionId),
  add: binding.add ? normalizeTarget(binding.add, extensionId) : undefined,
});
const placementItemRecord = (item: PlacementItem, extensionId: string): PlacementRecord["item"] =>
  item.kind === "view"
    ? { ...item, view: normalizedRef(item.view, extensionId) }
    : { kind: "binding", binding: bindingRecord(item.binding, extensionId) };
const slotItemRecord = (item: PageSlotItem, extensionId: string): SlotRecord["item"] =>
  item.kind === "view"
    ? { ...item, view: normalizedRef(item.view, extensionId) }
    : {
        kind: "binding",
        binding: { ...bindingRecord(item.binding, extensionId), cardinality: item.binding.cardinality },
      };
type RuntimePage = ExtensionRuntime["pages"][number];
const showsPageResource = (
  { contribution, extensionId }: ExtensionRuntime["placements"][number],
  page: RuntimePage,
) => {
  const { item, region, mode } = contribution;
  const { resource, main, mode: pageMode } = page.contribution;
  if (extensionId !== page.extensionId || region === "main" || item.kind !== "binding") return false;
  if (!resource || main.kind !== "view" || contributionRefId(mode) !== contributionRefId(pageMode)) return false;
  const shown = item.binding.kinds.map((kind) => contributionRefId(kind));
  return resource.kinds.every((kind) => shown.includes(contributionRefId(kind)));
};
/** The panel that a page's tab moves to and from. Without a declared one, it is the only side or bottom panel of the
 * extension that shows the page's kinds of resource and that no other page names. When several pages could use that
 * panel, it belongs to the one with the same view. */
const panelViewOf = (runtime: ExtensionRuntime, page: RuntimePage) => {
  if (page.contribution.panelView) return page.contribution.panelView;
  const named = runtime.pages.flatMap(({ contribution }) =>
    contribution.panelView ? [contributionRefId(contribution.panelView)] : [],
  );
  const [panel, ...others] = runtime.placements.filter(
    (placement) => showsPageResource(placement, page) && !named.includes(contributionRefId(placement.contribution.ref)),
  );
  if (!panel || others.length) return undefined;
  const { item, ref } = panel.contribution;
  const candidates = runtime.pages.filter(
    (candidate) => !candidate.contribution.panelView && showsPageResource(panel, candidate),
  );
  if (candidates.length === 1) return ref;
  const sameView = candidates.filter(
    ({ contribution: { main } }) =>
      main.kind === "view" &&
      item.kind === "binding" &&
      contributionRefId(main.view) === contributionRefId(item.binding.view),
  );
  return sameView.length === 1 && sameView[0] === page ? ref : undefined;
};
const tabRecord = (tab: RuntimePlacementTab | undefined, extensionId: string) =>
  tab
    ? {
        queryHandlerId: tab.queryHandlerId,
        refreshEventIds: refreshEventIds(tab.refreshEvents, extensionId),
      }
    : undefined;
const emptyRecord = (empty: LegacyPagePlaceholder | undefined, extensionId: string) => {
  if (!empty) return undefined;
  if (!("view" in empty)) return normalizedRef(empty, extensionId);
  return {
    ...empty,
    view: normalizedRef(empty.view, extensionId),
    breadcrumb: empty.breadcrumb
      ? {
          ...empty.breadcrumb,
          menu: empty.breadcrumb.menu?.map((group) => ({
            ...group,
            rows: group.rows.map((row) => ({
              ...row,
              action: row.action ? normalizeTarget(row.action, extensionId) : undefined,
            })),
          })),
        }
      : undefined,
  };
};
const mainRecord = (main: RuntimePageMain, extensionId: string) => {
  if (main.kind === "group") return { ...main, default: normalizedRef(main.default, extensionId) };
  if (main.kind === "panels")
    return {
      ...main,
      empty: emptyRecord(main.empty, extensionId),
      landing:
        main.landing && typeof main.landing !== "string" ? normalizedRef(main.landing, extensionId) : main.landing,
    };
  return {
    ...main,
    view: normalizedRef(main.view, extensionId),
    empty: emptyRecord(main.empty, extensionId),
    tab: tabRecord(main.tab, extensionId),
  };
};
const slotRecord = (slot: RuntimePageSlot, extensionId: string) => ({
  ...slot,
  addableIn: slot.addableIn ? [...slot.addableIn] : undefined,
  movableTo: slot.movableTo ? [...slot.movableTo] : undefined,
  item: slotItemRecord(slot.item, extensionId),
  tab: tabRecord(slot.tab, extensionId),
});
export const toPageRecords = (runtime: ExtensionRuntime): WorkbenchExtensionMetadata["pages"] =>
  runtime.pages.map((page) => {
    const panelView = panelViewOf(runtime, page);
    return {
      id: page.id,
      localId: page.localId,
      extensionId: page.extensionId,
      title: page.contribution.title,
      icon: page.contribution.icon,
      path: page.contribution.path,
      document: page.contribution.document,
      params: page.contribution.params,
      regionSettings: page.contribution.regionSettings,
      mode: normalizedRef(page.contribution.mode, page.extensionId),
      parent: page.contribution.parent ? normalizedRef(page.contribution.parent, page.extensionId) : undefined,
      resource: page.contribution.resource
        ? { kinds: page.contribution.resource.kinds.map((kind) => normalizedRef(kind, page.extensionId)) }
        : undefined,
      main: mainRecord(page.contribution.main, page.extensionId),
      panelView: panelView && normalizedRef(panelView, page.extensionId),
      slots: page.contribution.slots.map((slot) => slotRecord(slot, page.extensionId)),
    };
  });
export const toPlacementRecords = (runtime: ExtensionRuntime): WorkbenchExtensionMetadata["placements"] =>
  runtime.placements.map((placement) => ({
    id: placement.id,
    localId: placement.localId,
    extensionId: placement.extensionId,
    mode: normalizedRef(placement.contribution.mode, placement.extensionId),
    replaces: placement.contribution.replaces?.map((ref) => ({
      ...ref,
      page: normalizedRef(ref.page, placement.extensionId),
    })),
    item: placementItemRecord(placement.contribution.item, placement.extensionId),
    region: placement.contribution.region,
    order: placement.contribution.order,
    addableIn: placement.contribution.addableIn ? [...placement.contribution.addableIn] : undefined,
    movableTo: placement.contribution.movableTo ? [...placement.contribution.movableTo] : undefined,
    mountStrategy: placement.contribution.mountStrategy,
    hiddenByDefault: placement.contribution.hiddenByDefault,
    headerBorderBottom: placement.contribution.headerBorderBottom,
    tab: tabRecord(placement.contribution.tab, placement.extensionId),
  }));
