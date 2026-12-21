import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import type { LocalResourceLinks } from "pst-db/sqlite";

export type LocalKind = Parameters<LocalResourceLinks["readAnchors"]>[0];
export type LocalResource = Parameters<LocalResourceLinks["add"]>[0];
export type LocalLinkChange = Awaited<ReturnType<LocalResourceLinks["add"]>>[number];
export interface PrivateHistoryLinks
  extends Pick<LocalResourceLinks, "readAnchors" | "relatedLocalIds" | "add" | "remove"> {
  removeResource(resource: LocalResource): Promise<LocalLinkChange[]>;
  admit(resource: LocalResource, options?: { create?: boolean }): Promise<void>;
}
export interface CoreResourceLinks extends LocalResourceLinks {
  touchSource(resource: LocalResource): void;
  /** Actual deletion clears both directions. Ordinary remove only clears outgoing relations. */
  removeResource(resource: LocalResource): Promise<LocalLinkChange[]>;
  /** Indexed file:<id> existence; app SQL separately checks its local file foreign keys. */
  hasFileReferences(projectId: string, fileId: string): Promise<boolean>;
  /** Callback must remain synchronous: final app SQL runs in the indexed check's JS turn. */
  runWithFileReferences<T>(projectId: string, fileId: string, run: (used: boolean) => T): Promise<T>;
}
// Local session and workspace DTOs also accept a project ref without its host owner.
export const projectAnchorOwner = (ref: ResourceRef) =>
  ref.type === "project" && ref.extensionId === undefined ? { ...ref, extensionId: "pstdio" } : ref;
export const isPrivateHostAnchor = (resource: ResourceRef) =>
  resource.extensionId === "pstdio" && (resource.type === "project" || resource.type === "extension-upgrade-review");
export const validHostAnchor = (resource: ResourceRef, projectId: string) =>
  isPrivateHostAnchor(resource) &&
  !!resource.id &&
  !resource.device &&
  (resource.projectId === undefined || resource.projectId === projectId) &&
  (resource.type !== "project" || resource.id === projectId);
export const isHistoryAnchor = (resource: ResourceRef) => isLocalResource(resource) || isPrivateHostAnchor(resource);
export const isLocalResource = (resource: ResourceRef): resource is ResourceRef & { type: LocalKind } =>
  (!resource.extensionId || resource.extensionId === "pstdio") &&
  (resource.type === "session" || resource.type === "workspace");
