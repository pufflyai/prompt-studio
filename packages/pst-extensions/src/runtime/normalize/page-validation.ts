import type { ContributionRef } from "@pstdio/sdk/extensions";
import { pagePlaceholderView, workbenchModeDefinitions, workbenchPageDefinitions } from "@pstdio/sdk/extensions";
import type { RuntimePageRecord } from "../../types/runtime";
import { createDiagnostic } from "../diagnostics";
import type { Accumulator } from "./accumulator";
import { validatePageGroup } from "./page-group-validation";

export interface PageDiagnosticInput {
  code: string;
  fieldPath: string;
  message: string;
  record: RuntimePageRecord | { id: string; extensionId: string; sourcePath: string };
  failedReference?: string;
}

export const addPageDiagnostic = (runtime: Accumulator, input: PageDiagnosticInput) => {
  runtime.diagnostics.push(
    createDiagnostic({
      code: input.code,
      message: input.message,
      extensionId: input.record.extensionId,
      sourcePath: input.record.sourcePath,
      metadata: {
        contributionId: input.record.id,
        fieldPath: input.fieldPath,
        ...(input.failedReference ? { failedReference: input.failedReference } : {}),
      },
    }),
  );
};

export const normalizedRefId = <Kind extends string>(
  ref: { extensionId?: string; kind: Kind; id: string },
  ownerExtensionId: string,
) => `${ref.extensionId ?? ownerExtensionId}.${ref.kind}.${ref.id}`;

const ownRefMissing = (
  runtime: Accumulator,
  record: RuntimePageRecord,
  ref: ContributionRef<"view" | "resource-kind">,
  fieldPath: string,
) => {
  if (ref.extensionId !== record.extensionId) return;
  const found =
    ref.kind === "view"
      ? runtime.views.some((candidate) => candidate.id === normalizedRefId(ref, record.extensionId))
      : runtime.resourceKinds.some(
          (candidate) => candidate.extensionId === record.extensionId && candidate.localId === ref.id,
        );
  if (found) return;
  addPageDiagnostic(runtime, {
    code: ref.kind === "view" ? "extension_view_missing" : "extension_resource_kind_missing",
    fieldPath,
    failedReference: ref.id,
    message: `Unknown ${ref.kind} "${ref.id}"`,
    record,
  });
};

const hostModes = new Set<string>(Object.values(workbenchModeDefinitions).map((definition) => definition.ref.id));

const validateMode = (runtime: Accumulator, record: RuntimePageRecord) => {
  const mode = record.contribution.mode;
  const modeOwner = mode.extensionId ?? record.extensionId;
  const known =
    modeOwner === "pstdio"
      ? hostModes.has(mode.id)
      : runtime.modes.some((candidate) => candidate.id === normalizedRefId(mode, record.extensionId));
  if (known) return;
  addPageDiagnostic(runtime, {
    code: "extension_page_mode_invalid",
    fieldPath: `pages.${record.localId}.mode`,
    failedReference: mode.id,
    message: `Page "${record.localId}" names an unknown mode`,
    record,
  });
};

const validatePageStructure = (runtime: Accumulator, record: RuntimePageRecord) => {
  const page = record.contribution;
  const main = page.main;
  if (main.kind === "view") {
    ownRefMissing(runtime, record, main.view, `pages.${record.localId}.main.view`);
    if (main.empty)
      ownRefMissing(runtime, record, pagePlaceholderView(main.empty)!, `pages.${record.localId}.main.empty`);
  }
  page.resource?.kinds.forEach((kind, index) => {
    ownRefMissing(runtime, record, kind, `pages.${record.localId}.resource.kinds.${index}`);
  });
  validateMode(runtime, record);
};

const hostDefinitions = Object.values(workbenchPageDefinitions);
const reservedDefinitions = hostDefinitions.filter((definition) => !("legacy" in definition && definition.legacy));
const reservedPaths = new Set<string>(reservedDefinitions.map((definition) => definition.path).filter(Boolean));
const reservedPageIds = new Set<string>(reservedDefinitions.map((definition) => definition.ref.id));
const hostPageIds = new Set<string>(hostDefinitions.map((definition) => definition.ref.id));

const validatePaths = (runtime: Accumulator) => {
  const paths = new Map<string, RuntimePageRecord>();
  for (const record of runtime.pages) {
    const { path } = record.contribution;
    const fieldPath = `pages.${record.localId}.path`;
    if (reservedPageIds.has(record.localId)) {
      addPageDiagnostic(runtime, {
        code: "extension_page_id_reserved",
        fieldPath: `pages.${record.localId}.id`,
        failedReference: record.localId,
        message: `Page id "${record.localId}" is reserved by the host`,
        record,
      });
    }
    if (!path || !/^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/.test(path)) {
      addPageDiagnostic(runtime, {
        code: "extension_page_path_invalid",
        fieldPath,
        failedReference: path,
        message: `Page path "${path}" must contain lowercase kebab-case segments`,
        record,
      });
      continue;
    }
    if (reservedPaths.has(path)) {
      addPageDiagnostic(runtime, {
        code: "extension_page_path_invalid",
        fieldPath,
        failedReference: path,
        message: `Page path "${path}" is reserved by the host`,
        record,
      });
      continue;
    }
    const key = `${record.extensionId}:${path}`;
    const existing = paths.get(key);
    if (existing) {
      addPageDiagnostic(runtime, {
        code: "extension_page_path_invalid",
        fieldPath,
        failedReference: path,
        message: `Page path "${path}" is already used by "${existing.localId}"`,
        record,
      });
      continue;
    }
    paths.set(key, record);
  }
};

const validateParentCycles = (runtime: Accumulator) => {
  const pages = new Map(runtime.pages.map((page) => [page.id, page]));
  const visited = new Set<string>();
  const visiting = new Set<string>();
  const reported = new Set<string>();
  const visit = (page: RuntimePageRecord) => {
    if (visited.has(page.id)) return;
    visiting.add(page.id);
    const parent = page.contribution.parent;
    const parentId = parent ? normalizedRefId(parent, page.extensionId) : undefined;
    const parentPage = parentId ? pages.get(parentId) : undefined;
    const unknownHostParent = parent?.extensionId === "pstdio" && !hostPageIds.has(parent.id);
    if (unknownHostParent || (parent && parent.extensionId === page.extensionId && !parentPage)) {
      addPageDiagnostic(runtime, {
        code: "extension_page_missing",
        fieldPath: `pages.${page.localId}.parent`,
        failedReference: parent.id,
        message: `Unknown parent page "${parent.id}"`,
        record: page,
      });
    } else if (parentPage && visiting.has(parentPage.id) && !reported.has(parentPage.id)) {
      reported.add(parentPage.id);
      addPageDiagnostic(runtime, {
        code: "extension_page_parent_cycle",
        fieldPath: `pages.${page.localId}.parent`,
        failedReference: parentPage.localId,
        message: `Page parent cycle reaches "${parentPage.localId}"`,
        record: page,
      });
    } else if (parentPage) {
      visit(parentPage);
    }
    visiting.delete(page.id);
    visited.add(page.id);
  };
  for (const page of runtime.pages) visit(page);
};

const validatePanelView = (runtime: Accumulator, record: RuntimePageRecord) => {
  const { panelView, mode } = record.contribution;
  if (!panelView || panelView.extensionId !== record.extensionId) return;
  const placement = runtime.placements.find(({ id }) => id === normalizedRefId(panelView, record.extensionId));
  if (
    placement &&
    normalizedRefId(placement.contribution.mode, record.extensionId) === normalizedRefId(mode, record.extensionId)
  )
    return;
  addPageDiagnostic(runtime, {
    record,
    code: "extension_page_panel_invalid",
    fieldPath: `pages.${record.localId}.panelView`,
    failedReference: panelView.id,
    message: "The panel view must name a placement in the page's mode",
  });
};

export const validatePageDefinitions = (runtime: Accumulator) => {
  for (const record of runtime.pages) {
    validatePageStructure(runtime, record);
    validatePanelView(runtime, record);
    validatePageGroup(runtime, record);
  }
  validatePaths(runtime);
  validateParentCycles(runtime);
};
