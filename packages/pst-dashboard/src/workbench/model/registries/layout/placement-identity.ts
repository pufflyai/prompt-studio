import type { PlacementIdentity as ContractPlacementIdentity } from "@pstdio/sdk/extensions";

/** Tabs belong to the shell or a mode. A page owns only its content, one instance for each resource it shows. */
export type PlacementIdentity =
  | Exclude<ContractPlacementIdentity, { kind: "page" }>
  | { readonly kind: "page"; readonly pageId: string; readonly instanceKey: string };
