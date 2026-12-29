import {
  type NavigationTarget,
  type NavigationTargetPage,
  type NavigationTargetPanel,
  type PlacementContribution,
  type ResourceRef,
  workbenchPageDefinitions,
  workbenchPanelDefinitions,
} from "@pstdio/sdk/extensions";
import { isNavigationHref, type LegacyPagePlaceholder } from "pst-api-contracts/extension-kernel";
import type { RuntimeNavigationItemRecord, RuntimePageSlot } from "../../types/runtime";
import type { Accumulator } from "./accumulator";
import { addPageDiagnostic, normalizedRefId } from "./page-validation";

type NavigationOwner = Pick<RuntimeNavigationItemRecord, "id" | "localId" | "extensionId" | "sourcePath">;

interface Destination {
  bindingKinds: readonly string[];
  /** Whether each resource opens in its own tab, which can be a preview or pinned. */
  acceptsOpenIntent: boolean;
}

const validateResourceInput = (
  runtime: Accumulator,
  record: NavigationOwner,
  input: {
    destination: Destination;
    fieldPath: string;
    resource?: ResourceRef;
    open?: "preview" | "pin";
    targetKind: "page" | "panel";
  },
) => {
  const { destination, fieldPath, open, resource, targetKind } = input;
  const code = targetKind === "page" ? "extension_page_target_invalid" : "extension_panel_target_invalid";
  if (resource && destination.bindingKinds.length === 0) {
    addPageDiagnostic(runtime, {
      code,
      fieldPath: `${fieldPath}.resource`,
      failedReference: resource.type,
      message: `The ${targetKind} destination does not accept a resource`,
      record,
    });
  } else if (resource && !destination.bindingKinds.includes(resource.type)) {
    addPageDiagnostic(runtime, {
      code,
      fieldPath: `${fieldPath}.resource`,
      failedReference: resource.type,
      message: `Resource kind "${resource.type}" does not match ${destination.bindingKinds.join(", ")}`,
      record,
    });
  } else if (!resource && destination.bindingKinds.length > 0) {
    addPageDiagnostic(runtime, {
      code,
      fieldPath: `${fieldPath}.resource`,
      failedReference: destination.bindingKinds[0],
      message: `The ${targetKind} destination requires a resource of kind ${destination.bindingKinds.join(", ")}`,
      record,
    });
  }
  if (open && !destination.acceptsOpenIntent) {
    addPageDiagnostic(runtime, {
      code,
      fieldPath: `${fieldPath}.open`,
      failedReference: open,
      message: `The ${targetKind} destination does not open each resource in its own tab, so it accepts no open intent`,
      record,
    });
  }
};

const placementDestination = ({ item }: Pick<PlacementContribution, "item">): Destination => ({
  bindingKinds: item.kind === "binding" ? item.binding.kinds.map((kind) => kind.id) : [],
  acceptsOpenIntent: item.kind === "binding",
});

const slotDestination = (slot: Pick<RuntimePageSlot, "item">): Destination => ({
  bindingKinds: slot.item.kind === "binding" ? slot.item.binding.kinds.map((kind) => kind.id) : [],
  acceptsOpenIntent: slot.item.kind === "binding" && slot.item.binding.cardinality === "many",
});

const hostPages = new Map(Object.values(workbenchPageDefinitions).map((definition) => [definition.ref.id, definition]));

const resolvePageDestination = (
  runtime: Accumulator,
  record: NavigationOwner,
  target: NavigationTargetPage,
  fieldPath: string,
) => {
  const owner = target.page.extensionId ?? record.extensionId;
  if (owner === "pstdio") {
    const definition = hostPages.get(target.page.id);
    if (!definition) {
      addPageDiagnostic(runtime, {
        code: "extension_page_missing",
        fieldPath: `${fieldPath}.page`,
        failedReference: target.page.id,
        message: `Unknown host page "${target.page.id}"`,
        record,
      });
      return undefined;
    }
    return {
      bindingKinds: definition.primary.resourceKinds,
      acceptsOpenIntent: definition.primary.cardinality === "many",
    } satisfies Destination;
  }
  if (owner !== record.extensionId) return undefined;
  const page = runtime.pages.find((candidate) => candidate.id === normalizedRefId(target.page, record.extensionId));
  if (!page) {
    addPageDiagnostic(runtime, {
      code: "extension_page_missing",
      fieldPath: `${fieldPath}.page`,
      failedReference: target.page.id,
      message: `Unknown page "${target.page.id}"`,
      record,
    });
    return undefined;
  }
  const main = page.contribution.main;
  let acceptsOpenIntent = main.kind === "view" && main.cardinality === "many";
  if (main.kind === "panels" && main.landing && typeof main.landing !== "string") {
    const id = normalizedRefId(main.landing, page.extensionId);
    const item = runtime.placements.find((placement) => placement.id === id)?.contribution.item;
    acceptsOpenIntent = item?.kind === "binding";
  }
  return {
    bindingKinds: page.contribution.resource?.kinds.map((kind) => kind.id) ?? [],
    acceptsOpenIntent,
  } satisfies Destination;
};

const validatePageTarget = (
  runtime: Accumulator,
  record: NavigationOwner,
  target: NavigationTargetPage,
  fieldPath: string,
  ancestors: Set<NavigationTargetPage>,
) => {
  if (ancestors.has(target)) {
    addPageDiagnostic(runtime, {
      code: "extension_page_target_invalid",
      fieldPath: `${fieldPath}.parent`,
      message: "Page target parent chain contains a cycle",
      record,
    });
    return;
  }
  const destination = resolvePageDestination(runtime, record, target, fieldPath);
  if (destination) {
    validateResourceInput(runtime, record, {
      destination,
      fieldPath,
      resource: target.resource,
      open: target.open,
      targetKind: "page",
    });
  }
  if (!target.parent) return;
  const next = new Set(ancestors);
  next.add(target);
  validatePageTarget(runtime, record, target.parent, `${fieldPath}.parent`, next);
};

const hostPanels = new Map(
  Object.values(workbenchPanelDefinitions).map((definition) => [definition.ref.id, definition]),
);

const resolvePlacementDestination = (
  runtime: Accumulator,
  record: NavigationOwner,
  target: NavigationTargetPanel,
  fieldPath: string,
) => {
  if (target.panel.kind === "page-slot") {
    const panel = target.panel;
    const owner = panel.page.extensionId ?? record.extensionId;
    if (owner !== record.extensionId) return undefined;
    const replacement = runtime.placements.find(
      (placement) =>
        placement.extensionId === record.extensionId &&
        placement.contribution.replaces?.some(
          (previous) =>
            previous.id === panel.id &&
            normalizedRefId(previous.page, placement.extensionId) === normalizedRefId(panel.page, record.extensionId),
        ),
    );
    if (replacement) return placementDestination(replacement.contribution);
    const page = runtime.pages.find((candidate) => candidate.id === normalizedRefId(panel.page, record.extensionId));
    const slot = page?.contribution.slots.find((candidate) => candidate.id === panel.id);
    if (!slot) {
      addPageDiagnostic(runtime, {
        code: "extension_panel_target_invalid",
        fieldPath: `${fieldPath}.panel`,
        failedReference: panel.id,
        message: `Unknown auxiliary page slot "${panel.id}"`,
        record,
      });
      return undefined;
    }
    return slotDestination(slot);
  }

  const owner = target.panel.extensionId ?? record.extensionId;
  if (owner === "pstdio") {
    const definition = hostPanels.get(target.panel.id);
    if (!definition) {
      addPageDiagnostic(runtime, {
        code: "extension_panel_target_invalid",
        fieldPath: `${fieldPath}.panel`,
        failedReference: target.panel.id,
        message: `Unknown host panel "${target.panel.id}"`,
        record,
      });
      return undefined;
    }
    return {
      bindingKinds: definition.resourceKinds,
      acceptsOpenIntent: true,
    } satisfies Destination;
  }
  if (owner !== record.extensionId) return undefined;
  const placement = runtime.placements.find(
    (candidate) => candidate.id === normalizedRefId(target.panel, record.extensionId),
  );
  if (!placement) {
    addPageDiagnostic(runtime, {
      code: "extension_panel_target_invalid",
      fieldPath: `${fieldPath}.panel`,
      failedReference: target.panel.id,
      message: `Unknown mode placement "${target.panel.id}"`,
      record,
    });
    return undefined;
  }
  return placementDestination(placement.contribution);
};

const validatePanelTarget = (
  runtime: Accumulator,
  record: NavigationOwner,
  target: NavigationTargetPanel,
  fieldPath: string,
) => {
  const destination = resolvePlacementDestination(runtime, record, target, fieldPath);
  if (!destination) return;
  validateResourceInput(runtime, record, {
    destination,
    fieldPath,
    resource: target.resource,
    open: target.open,
    targetKind: "panel",
  });
};

const validateTarget = (runtime: Accumulator, record: NavigationOwner, target: NavigationTarget, fieldPath: string) => {
  if (target.kind === "page") validatePageTarget(runtime, record, target, fieldPath, new Set());
  if (target.kind === "panel") validatePanelTarget(runtime, record, target, fieldPath);
  if (target.kind !== "compound") return;

  for (const [index, item] of target.targets.entries()) {
    if (item.kind === "page") validatePageTarget(runtime, record, item, `${fieldPath}.targets.${index}`, new Set());
    if (item.kind === "panel") validatePanelTarget(runtime, record, item, `${fieldPath}.targets.${index}`);
  }
};

export const validatePageNavigationTargets = (runtime: Accumulator) => {
  for (const record of runtime.navigationItems) {
    validateTarget(runtime, record, record.contribution.action, `navigationItems.${record.localId}.action`);
  }
  for (const record of runtime.pages) {
    const main = record.contribution.main;
    const empty: LegacyPagePlaceholder | undefined = main.kind === "group" ? undefined : main.empty;
    if (!empty || !("view" in empty)) continue;
    for (const [groupIndex, group] of (empty.breadcrumb?.menu ?? []).entries()) {
      for (const [rowIndex, row] of group.rows.entries()) {
        if (row.action)
          validateTarget(
            runtime,
            record,
            row.action,
            `pages.${record.localId}.main.empty.breadcrumb.menu.${groupIndex}.rows.${rowIndex}.action`,
          );
      }
    }
  }
};

/** Check returned owner navigation against the enabled runtime without changing its diagnostics. */
export const isRuntimeNavigationTargetAvailable = (runtime: Accumulator, target: NavigationTarget): boolean => {
  if (target.kind === "href") return isNavigationHref(target.href);
  if (target.kind === "compound")
    return target.targets.every((item) => isRuntimeNavigationTargetAvailable(runtime, item));
  if (target.kind !== "page" && target.kind !== "panel") return false;
  let extensionId: string | undefined;
  if (target.kind === "page") extensionId = target.page.extensionId;
  else extensionId = target.panel.kind === "placement" ? target.panel.extensionId : target.panel.page.extensionId;
  if (!extensionId) return false;
  const checking = { ...runtime, diagnostics: [] };
  const record = { id: "resource-resolution", localId: "resource-resolution", extensionId, sourcePath: "" };
  validateTarget(checking, record, target.kind === "page" ? { ...target, parent: undefined } : target, "target");
  if (checking.diagnostics.length) return false;
  return target.kind !== "page" || !target.parent || isRuntimeNavigationTargetAvailable(runtime, target.parent);
};
