import { type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";
import { resourceLinkFallback, resourceLinkTarget } from "pstdio-api-contracts/extension-kernel";
import { getRuntimeApiClient } from "@/lib/api";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getDashboardSelectedProjectId } from "@/shared/app/project-context";
import { canonicalDashboardResource } from "@/shared/extensions/resource-identity";
import { getCachedDashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import { toWorkbenchNavigationTarget } from "@/workbench/public/extensions";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { getResourceLinkAuthority } from "./resource-link-authority";

export const resolveLinkedResources = async (
  ctx: WorkbenchModuleContext,
  projectId: string,
  resources: ResourceRef[],
  signal?: AbortSignal,
  owner = getRuntimeCollections(),
  authority = getResourceLinkAuthority(owner)(projectId),
) => {
  authority.throwIfAborted();
  signal?.throwIfAborted();
  const refs = [
    ...new Map(
      resources.map((ref) => {
        const resource = canonicalDashboardResource(ref, projectId);
        return [resourceKey(resource), resource] as const;
      }),
    ).values(),
  ];
  const resolved = await getRuntimeApiClient(owner).projects.resolveResourceOpenings(projectId, refs, {
    signal,
    includeWeb: true,
  });
  authority.throwIfAborted();
  signal?.throwIfAborted();
  const kinds = getCachedDashboardExtensionMetadata(projectId)?.resourceKinds;
  const order = new Map(refs.map((ref, index) => [resourceKey(ref), index]));
  return resolved
    .sort((a, b) => order.get(resourceKey(a.resource))! - order.get(resourceKey(b.resource))!)
    .map(({ resource, target }) => {
      const fallback = target && resourceLinkFallback(target);
      return {
        resource,
        group: kinds?.find((kind) => kind.extensionId === resource.extensionId && kind.localId === resource.type)
          ?.label,
        target: target ? toWorkbenchNavigationTarget(target) : undefined,
        fallbackLabel: fallback && (fallback.kind === "page" ? "Open in Main" : "Open using default placement"),
        open: target
          ? async (placement?: "registered", source?: ResourceRef) => {
              if (
                authority.aborted ||
                owner.isDisposed() ||
                getRuntimeCollections() !== owner ||
                getDashboardSelectedProjectId(ctx) !== projectId
              )
                return;
              const navigation = placement === "registered" && fallback ? fallback : resourceLinkTarget(target);
              const sourceKey = source && resourceKey(source);
              const sideSource =
                sourceKey &&
                ctx.layout
                  .listPanelInstances("side")
                  .find((item) => item.resource && resourceKey(item.resource) === sourceKey);
              const invocation = sideSource && ctx.viewers.captureContext(sideSource.placementIdentity);
              await ctx.navigation.openTarget(toWorkbenchNavigationTarget(navigation), invocation || undefined);
            }
          : undefined,
      };
    });
};
