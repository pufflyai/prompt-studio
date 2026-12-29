import type { ResourceRef } from "@pstdio/sdk/extensions";
import { contextualResourceRef } from "../../shared/contributions/resource-identity";
import { preserveResourceReopenAuthority } from "../resources/resource-reopen";
import type { WorkbenchPageLocationCommitInput } from "./page-registry-internals";
import type {
  WorkbenchPageContentState,
  WorkbenchPageContribution,
  WorkbenchPageRegistryStoreState,
  WorkbenchPageResourceCodec,
} from "./page-registry-types";
import { pageResourceContextKey, pageResourceInstanceKey } from "./page-resource-context";
import { pageStateKey } from "./page-state-key";
import { validatePageResourceTarget } from "./page-validation";

/** Resolving a reference adds detail to its URI. The open document keeps its identity, and with it its live view. */
const openInstanceKey = <Value>(input: {
  page: WorkbenchPageContribution;
  target: WorkbenchPageLocationCommitInput;
  current: WorkbenchPageRegistryStoreState<Value>;
  resources: WorkbenchPageResourceCodec;
}) => {
  const { page, target, current, resources } = input;
  if (current.activePageId !== page.id || current.projectId !== target.projectId || !target.resource) return undefined;
  const open = current.pageStates[pageStateKey(page, current.location, resources)];
  if (!open?.resource) return undefined;
  const normalize = (resource: ResourceRef) =>
    contextualResourceRef(resources.normalize(resource), target.projectId, page.resource?.kinds ?? []);
  const next = normalize(target.resource);
  const shown = normalize(open.resource);
  const same =
    pageResourceContextKey(page, shown) === pageResourceContextKey(page, next) &&
    pageResourceInstanceKey(page, shown, resources) === pageResourceInstanceKey(page, next, resources);
  return same ? open.instanceKey : undefined;
};

/** What the page shows at a location, or nothing without a view or while a resource page has no resource. */
export const pageContentState = <Value>(
  page: WorkbenchPageContribution,
  target: WorkbenchPageLocationCommitInput,
  current: WorkbenchPageRegistryStoreState<Value>,
  resources: WorkbenchPageResourceCodec,
): WorkbenchPageContentState | undefined => {
  validatePageResourceTarget(page, target.resource);
  if (!page.view) return undefined;
  if (!target.resource) return page.resource ? undefined : { instanceKey: "default" };
  const resource = preserveResourceReopenAuthority(target.resource, resources.normalize(target.resource));
  const { page: ref, parent, params } = target.location;
  return {
    instanceKey:
      openInstanceKey({ page, target, current, resources }) ?? pageResourceInstanceKey(page, resource, resources),
    resource,
    pageContext: { page: ref, parent, params },
    ...(target.section ? { section: target.section } : {}),
    ...(target.position ? { position: target.position } : {}),
  };
};
