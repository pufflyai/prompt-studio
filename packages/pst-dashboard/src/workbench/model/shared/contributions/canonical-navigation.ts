import type { ResourceRef } from "@pstdio/sdk/extensions";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { NavigationTarget } from "../../registries/navigation/navigation-registry";

const owned = <T extends { extensionId?: string }>(ref: T): T =>
  ref.extensionId ? { ...ref, extensionId: canonicalExtensionId(ref.extensionId) } : ref;
export const canonicalNavigationTarget = (target: NavigationTarget): NavigationTarget => {
  if (target.kind === "compound")
    return { ...target, targets: target.targets.map(canonicalNavigationTarget) } as NavigationTarget;
  if (target.kind === "status") return { ...target, item: owned(target.item) };
  const resource = "resource" in target && target.resource ? owned(target.resource as ResourceRef) : undefined;
  if (target.kind === "page")
    return {
      ...target,
      page: owned(target.page),
      ...(resource && { resource }),
      parent: target.parent ? (canonicalNavigationTarget(target.parent) as typeof target.parent) : undefined,
    };
  if (target.kind === "dialog") return { ...target, page: owned(target.page), ...(resource && { resource }) };
  if (target.kind === "panel") {
    if (target.panel.kind === "shell-placement") return target;
    return {
      ...target,
      ...(resource && { resource }),
      panel: owned(target.panel),
    } as NavigationTarget;
  }
  if (target.kind === "viewer")
    return { ...target, page: target.page ? owned(target.page) : undefined, ...(resource && { resource }) };
  return target;
};
