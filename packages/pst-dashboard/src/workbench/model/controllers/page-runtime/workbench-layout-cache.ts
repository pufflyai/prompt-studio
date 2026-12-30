import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import type { LayoutPersistenceAdapter } from "../../registries/layout/layout-model-types";
import { restoreLayoutPresentation } from "../../registries/layout/layout-tab-presentation";
import {
  type WorkbenchLayout,
  type WorkbenchWidgetPlacement,
  workbenchRegions,
} from "../../registries/layout/layout-types";
import { getWorkbenchModePanelForRegion } from "../../registries/modes/mode-layout";
import { removeViewContextResources } from "../../registries/pages/page-location-resource-removal";
import type { WorkbenchPageContribution } from "../../registries/pages/page-registry-types";
import { runWorkbenchEffect } from "../../shared/workbench-effect";
import type { createWorkbenchInput, WorkbenchPagePersistenceScopeInput } from "../../workbench-core-types";
import { canonicalLayout } from "./canonical-layout";
import { createOpenPlacementInventory } from "./open-placement-inventory";
import { createPageHeaderCache } from "./page-header-layout";
import { retainUnavailableModePlacements } from "./unavailable-mode-placements";

const selectPlacements = (
  layout: WorkbenchLayout,
  include: (placement: WorkbenchWidgetPlacement, region: (typeof workbenchRegions)[number]) => boolean,
) => {
  const regions = { ...layout.regions };
  for (const id of workbenchRegions) {
    const region = layout.regions[id];
    const widgets = region.widgets.filter((widget) => include(widget, id));
    regions[id] = {
      ...region,
      widgets,
      activeWidgetId: widgets.some((widget) => widget.widgetId === region.activeWidgetId)
        ? region.activeWidgetId
        : undefined,
    };
  }
  return { ...layout, regions };
};
/** Pages do not own tabs. A layout that was saved with some loses them, and closes a panel that had no others. */
const withoutPageTabs = (layout: WorkbenchLayout) => {
  if (!Object.values(layout.regions).some(({ widgets }) => widgets.some((p) => p.placementIdentity?.kind === "page")))
    return layout;
  const kept = selectPlacements(layout, (placement) => placement.placementIdentity?.kind !== "page");
  for (const id of ["side", "secondary"] as const)
    if (layout.regions[id].widgets.length && !kept.regions[id].widgets.length)
      kept.regions[id] = { ...kept.regions[id], visible: false };
  return kept;
};
/** The tabs of Main were saved for each page. Main has none now. */
const isMainTabsScope = (scope: string | undefined) => /^workbench-(collection-)?main:/.test(scope ?? "");
const modeScope = (projectId: string | undefined, modeId: string) =>
  `workbench-mode:${JSON.stringify([projectId ?? null, modeId])}`;
const isModePlacement = (placement: WorkbenchWidgetPlacement, region: (typeof workbenchRegions)[number]) =>
  region !== "main" &&
  (placement.placementIdentity?.kind === "mode" || Boolean(getWorkbenchModePanelForRegion(region)));

const modeSnapshot = (layout: WorkbenchLayout, modeId: string) =>
  selectPlacements(
    layout,
    (p, region) =>
      isModePlacement(p, region) && (p.placementIdentity?.kind !== "mode" || p.placementIdentity.modeId === modeId),
  );

const createLayoutAdapter = (
  input: createWorkbenchInput,
  memory: Map<string | undefined, WorkbenchLayout>,
): LayoutPersistenceAdapter => {
  return input.persistence
    ? {
        getLayout: (scope) => input.persistence?.getSnapshot(scope)?.layout,
        setLayout: (layout, scope) => input.persistence?.setSnapshot({ layout }, scope),
        removeLayout: input.persistence.removeSnapshot
          ? (scope) => input.persistence?.removeSnapshot?.(scope)
          : undefined,
        listLayouts: () => input.persistence?.listLayouts?.() ?? [],
        onDidChangeLayout: input.persistence?.onDidChangeLayout,
        flush: input.persistence.flush,
        dispose: input.persistence.dispose,
      }
    : (input.layoutPersistence ?? {
        getLayout: (scope) => memory.get(scope),
        setLayout: (layout, scope) => memory.set(scope, layout),
        removeLayout: (scope) => {
          memory.delete(scope);
        },
      });
};

/** Header choices belong to a page. Tabs and geometry belong to its project and mode. */
export const createWorkbenchLayoutCache = (
  input: createWorkbenchInput,
  getActiveMode: () => string | undefined = () => undefined,
  getTab: (contributionId: string) => WorkbenchWidgetPlacement["tab"] = () => undefined,
  getPages: () => readonly WorkbenchPageContribution[] = () => [],
  registeredModePlacements?: (modeId: string) => ReadonlySet<string>,
  identityId: (id: string) => string = (id) => id,
  canonicalId: (id: string) => string = (id) => id,
) => {
  const memory = new Map<string | undefined, WorkbenchLayout>();
  const inventory = createOpenPlacementInventory();
  let restored = false;
  let disposed = false;
  let knownPages = getPages();
  const adapter = createLayoutAdapter(input, memory);
  const remember = (scope: string | undefined, layout: WorkbenchLayout | undefined) => {
    if (disposed) return undefined;
    const normalized = layout && withoutPageTabs(canonicalLayout(layout, canonicalId));
    inventory.set(scope, normalized);
    return normalized;
  };
  const stopInventory = adapter.onDidChangeLayout?.((scope, layout) => remember(scope, layout));
  const read = (scope?: string) => {
    if (disposed) return undefined;
    const layout = remember(
      scope,
      runWorkbenchEffect(`layout cache read for ${scope ?? "unscoped"}`, () => adapter.getLayout(scope)),
    );
    return layout ? restoreLayoutPresentation(layout, getTab) : undefined;
  };
  const write = (layout: WorkbenchLayout, scope?: string) => {
    if (disposed) return false;
    return runWorkbenchEffect(`layout cache write for ${scope ?? "unscoped"}`, () => {
      adapter.setLayout(layout, scope);
      inventory.set(scope, layout);
      return true;
    });
  };
  const clear = (scope: string, fallback: WorkbenchLayout) => {
    if (disposed) return;
    runWorkbenchEffect(`remove default page layout for ${scope}`, () => {
      if (adapter.removeLayout) adapter.removeLayout(scope);
      else if (adapter.getLayout(scope)) adapter.setLayout(fallback, scope);
    });
    inventory.set(scope, adapter.removeLayout ? undefined : adapter.getLayout(scope));
  };
  const rememberSaved = () => {
    restored = true;
    for (const { scope, layout } of adapter.listLayouts?.() ?? []) {
      if (isMainTabsScope(scope))
        runWorkbenchEffect(`remove tabs of Main in ${scope}`, () => adapter.removeLayout?.(scope!));
      else remember(scope, layout);
    }
  };
  const headers = createPageHeaderCache({ read, write, clear, identityId });
  const restoreInventory = (current: WorkbenchLayout) => {
    const pages = getPages();
    if (pages.length !== knownPages.length || pages.some((page, index) => page !== knownPages[index])) {
      knownPages = pages;
      restored = false;
    }
    if (!restored) rememberSaved();
    inventory.setCurrent(current);
    return inventory;
  };
  return {
    modeScope,
    cachedPlacement: inventory.getPlacement,
    listPlacements: (current: WorkbenchLayout) => restoreInventory(current).getPlacements(),
    placementIds: (current: WorkbenchLayout) => restoreInventory(current).getIds(),
    listResources: (current: WorkbenchLayout) => restoreInventory(current).getResources(),
    loadPageHeaders: (context: WorkbenchPagePersistenceScopeInput) =>
      context.pageId ? headers.load(context) : undefined,
    savePageHeaders(context: WorkbenchPagePersistenceScopeInput, layout: WorkbenchLayout) {
      if (context.modeId && context.pageId) headers.save(context, layout);
    },
    removeResource(resource: ResourceRef) {
      if (!restored) rememberSaved();
      const scopes = inventory.getScopes(resource);
      for (const scope of scopes) {
        const layout = read(scope);
        if (layout) {
          const remaining = selectPlacements(
            layout,
            (placement) => resourceKey(placement.resource) !== resourceKey(resource),
          );
          for (const region of Object.values(remaining.regions))
            region.widgets = region.widgets.map((widget) =>
              removeViewContextResources(widget, getPages(), (value) => resourceKey(value) === resourceKey(resource)),
            );
          write(remaining, scope);
        } else inventory.removeResource(scope, resource);
      }
      return scopes.length > 0;
    },
    layout: {
      ...adapter,
      dispose() {
        if (disposed) return;
        disposed = true;
        try {
          stopInventory?.();
        } finally {
          try {
            adapter.dispose?.();
          } finally {
            memory.clear();
          }
        }
      },
      getLayout: read,
      setLayout: (layout: WorkbenchLayout, scope?: string) => {
        const snapshot = selectPlacements(
          layout,
          (p, region) => !getActiveMode() || (region !== "main" && !isModePlacement(p, region)),
        );
        for (const id of workbenchRegions) {
          snapshot.regions[id].savedWidgetOrder = layout.regions[id].widgets.map((widget) => widget.widgetId);
        }
        return write(snapshot, scope);
      },
    },
    readMode: (projectId: string | undefined, modeId: string) => read(modeScope(projectId, identityId(modeId))),
    clearMode: (projectId: string | undefined, modeId: string, fallback: WorkbenchLayout) =>
      clear(modeScope(projectId, identityId(modeId)), fallback),
    saveMode(projectId: string | undefined, modeId: string, layout: WorkbenchLayout, activatedWidgetId?: string) {
      const scope = modeScope(projectId, identityId(modeId));
      const current = modeSnapshot(layout, modeId);
      return write(
        registeredModePlacements
          ? retainUnavailableModePlacements(
              current,
              read(scope),
              modeId,
              registeredModePlacements(modeId),
              activatedWidgetId,
            )
          : current,
        scope,
      );
    },
  };
};
