import type { ResourceAnchor, ResourceRef } from "pstdio-api-contracts/extension-kernel";

export type LocalResourceKind = "session" | "workspace";
export type LocalResource = ResourceRef & { projectId: string; extensionId: string };
export type LocalLinkChange = { source: ResourceRef; target: ResourceAnchor };
export interface LocalResourceLinks {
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
}
