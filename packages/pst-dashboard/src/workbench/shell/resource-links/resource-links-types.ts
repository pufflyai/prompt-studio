import type { ResourceAnchor, ResourceAnchorPage, ResourceAnchorQuery, ResourceRef } from "@pstdio/sdk/extensions";
import type { NavigationTarget, ResourceBrowseEntry } from "../../model";
import type { OperationStatus } from "../../model/registries/mutations/operation-types";

export interface ResourceLinkCandidate {
  resource: ResourceRef;
  target?: NavigationTarget;
  description?: string;
  indicator?: ResourceBrowseEntry["indicator"];
  group?: string;
  fallbackLabel?: string;
  open?: (placement?: "registered", source?: ResourceRef) => void | Promise<void>;
}

export type ResourceLinkChange = { source: ResourceRef } & (
  | { kind: "add"; targets: ResourceAnchor[]; preserveExisting?: boolean }
  | { kind: "remove"; targets: ResourceRef[] }
);

export interface ResourceLinkChangePreview {
  id: symbol;
  status: OperationStatus;
  change: ResourceLinkChange;
}

export interface ResourceLinksService {
  retirementSignal?: AbortSignal;
  changes?: {
    getSnapshot(): readonly ResourceLinkChangePreview[];
    subscribe(listener: () => void): () => void;
    observe(refresh: (signal: AbortSignal) => Promise<void>): () => void;
  };
  list(input: ResourceAnchorQuery): Promise<ResourceAnchorPage>;
  add(source: ResourceRef, targets: ResourceAnchor[], options?: { preserveExisting?: boolean }): Promise<void>;
  remove(source: ResourceRef, targets: ResourceRef[]): Promise<void>;
  search(
    query: string,
    signal?: AbortSignal,
    page?: {
      liveScope?: object;
      cursors?: ReadonlyMap<string, string>;
      next: Map<string, string>;
      requireComplete?: boolean;
      /** Receives the first page as providers answer, before the search settles. */
      progress?(candidates: ResourceLinkCandidate[]): void;
    },
  ): Promise<ResourceLinkCandidate[]>;
  resolve(resources: ResourceRef[], signal?: AbortSignal): Promise<ResourceLinkCandidate[]>;
  subscribe(listener: () => void): () => void;
}
