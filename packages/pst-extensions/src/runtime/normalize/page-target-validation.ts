import {
  type NavigationTarget,
  type NavigationTargetPage,
  type NavigationTargetPanel,
  type PlacementContribution,
  type PlacementRef,
  type ResourceRef,
  workbenchPageDefinitions,
  workbenchPanelDefinitions,
} from "@pstdio/sdk/extensions";
import { isNavigationHref, type LegacyPagePlaceholder } from "pst-api-contracts/extension-kernel";
import type { RuntimeNavigationItemRecord } from "../../types/runtime";
import type { Accumulator } from "./accumulator";
import { addPageDiagnostic, normalizedRefId } from "./page-validation";

type NavigationOwner = Pick<RuntimeNavigationItemRecord, "id" | "localId" | "extensionId" | "sourcePath">;

interface Destination {
  bindingKinds: readonly string[];
  /** Whether it opens in a tab, which can be a preview or pinned. */
  acceptsOpenIntent: boolean;
  /** The page has content without one, or the target names a section of the open page, which keeps its resource. */
  resourceOptional?: boolean;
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
  } else if (!resource && !destination.resourceOptional && destination.bindingKinds.length > 0) {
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
      // Main ignores the choice between a preview and a pinned tab. A page opened in a panel uses it.
      acceptsOpenIntent: true,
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
  const { main } = page.contribution;
  return {
    bindingKinds: page.contribution.resource?.kinds.map((kind) => kind.id) ?? [],
    acceptsOpenIntent: true,
    resourceOptional: Boolean(target.tab) || (main.kind === "view" && Boolean(main.empty)),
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
  const panel = target.panel as PlacementRef;
  const owner = panel.extensionId ?? record.extensionId;
  if (owner === "pstdio") {
    const definition = hostPanels.get(panel.id);
    if (!definition) {
      addPageDiagnostic(runtime, {
        code: "extension_panel_target_invalid",
        fieldPath: `${fieldPath}.panel`,
        failedReference: panel.id,
        message: `Unknown host panel "${panel.id}"`,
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
  const placement = runtime.placements.find((candidate) => candidate.id === normalizedRefId(panel, record.extensionId));
  if (!placement) {
    addPageDiagnostic(runtime, {
      code: "extension_panel_target_invalid",
      fieldPath: `${fieldPath}.panel`,
      failedReference: panel.id,
      message: `Unknown mode placement "${panel.id}"`,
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
  const { extensionId } = target.kind === "page" ? target.page : (target.panel as PlacementRef);
  if (!extensionId) return false;
  const checking = { ...runtime, diagnostics: [] };
  const record = { id: "resource-resolution", localId: "resource-resolution", extensionId, sourcePath: "" };
  validateTarget(checking, record, target.kind === "page" ? { ...target, parent: undefined } : target, "target");
  if (checking.diagnostics.length) return false;
  return target.kind !== "page" || !target.parent || isRuntimeNavigationTargetAvailable(runtime, target.parent);
};
