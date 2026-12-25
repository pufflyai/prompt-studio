import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";

export type LocalResourceKind = "session" | "workspace";
export type LocalResource = ResourceRef & { projectId: string; extensionId: string };
export type LocalLinkChange = { source: ResourceRef; target: ResourceAnchor };
export interface LocalResourceLinks {
  /** Source/file ownership is acquired before this project gate; it spans final app SQL too. */
  withSourceAdmission<T>(resource: LocalResource, run: () => Promise<T>, options?: { create?: boolean }): Promise<T>;
  readAnchors(
    kind: LocalResourceKind,
    projectId: string,
    id: string,
    options?: { includeIncoming?: boolean; signal?: AbortSignal },
  ): Promise<ResourceAnchor[]>;
  relatedLocalIds(
    kind: LocalResourceKind,
    projectId: string,
    anchor: ResourceRef,
    options: { limit: number; after?: string; signal?: AbortSignal; direction?: "outgoing" | "incoming" | "both" },
  ): Promise<{ ids: string[]; next: string | null }>;
  add(resource: LocalResource, anchors: ResourceAnchor[]): Promise<LocalLinkChange[]>;
  remove(resource: LocalResource, refs: ResourceRef[]): Promise<LocalLinkChange[]>;
  removeResource(resource: LocalResource): Promise<LocalLinkChange[]>;
  hasFileReferences(projectId: string, fileId: string): Promise<boolean>;
  /** The callback must stay synchronous so no new reference can land before final app SQL. */
  runWithFileReferences<T>(projectId: string, fileId: string, run: (used: boolean) => T): Promise<T>;
}

export interface LocalResourceCleanupHandlers {
  removeSessionEvents?(projectId: string, id: string): void;
  onCleanupError(error: unknown, resource: LocalResource): void;
  onRepaired(changes: LocalLinkChange[]): void | Promise<void>;
}
