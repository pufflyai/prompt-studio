import type { ResourceAction, ResourceKindDefinition, ResourceKindRef } from "pst-api-contracts/extension-kernel";

/** Adds to a kind of resource that Prompt Studio owns: a session or a workspace. */
export interface ResourceKindExtension {
  readonly kind: ResourceKindRef;
  readonly actions: readonly ResourceAction[];
}
/** A resource kind of the extension, with what its resources offer in every menu where they appear. */
export type AuthoredResourceKind = ResourceKindDefinition & { readonly actions?: readonly ResourceAction[] };

/** Add actions to sessions or workspaces. List the result in `resourceKinds`, beside the extension's own kinds. */
export const extendResourceKind = (extension: ResourceKindExtension) => extension;

/** Separate the resource kinds of an extension from the actions that its own and other resources offer. */
export const splitResourceKinds = (declared: readonly (AuthoredResourceKind | ResourceKindExtension)[]) => {
  const resourceKinds: ResourceKindDefinition[] = [];
  const resourceActions = declared.flatMap((entry) => {
    if ("kind" in entry) return entry.actions.map((action) => ({ ...action, resource: entry.kind }));
    const { actions, ...kind } = entry;
    resourceKinds.push(kind);
    return (actions ?? []).map((action) => ({ ...action, resource: kind.ref }));
  });
  return { resourceKinds, resourceActions };
};
