import type { ResourceKindRef, ViewRef } from "./contribution-identity";
import type { NavigationTarget } from "./navigation-target";

export interface ResourceConstraint {
  readonly kinds: readonly ResourceKindRef[];
}

/** Opens each resource in its own tab: a preview until a person pins it. */
export interface ResourceBinding extends ResourceConstraint {
  readonly view: ViewRef;
  readonly add?: NavigationTarget;
}
