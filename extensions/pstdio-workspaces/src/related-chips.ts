import { type NavigationTarget, type ResourceRef, resourceKey } from "@pstdio/sdk/extensions";

export const relatedChips = (
  targets: ResourceRef[],
  resolutions: { resource: ResourceRef; target?: NavigationTarget }[],
) =>
  targets.map((target) => {
    const resolved = resolutions.find((item) => resourceKey(item.resource) === resourceKey(target));
    return {
      id: resourceKey(target),
      label: resolved?.resource.label ?? target.label ?? target.id,
      ...(resolved?.target ? { action: resolved.target } : {}),
      // Local badges keep their configured placement and compound actions.
      ...(resolved?.target?.kind === "href" ? { resource: resolved.resource, icon: resolved.resource.icon } : {}),
    };
  });
