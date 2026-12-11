import type { ResourceAnchor, ResourceRef } from "pstdio-api-contracts/extension-kernel";
import type { SpaceHandle } from "../records/service";
import { readSharedAnchors, relatedSharedLocalIds } from "./links-read";
import { removeSharedResource } from "./links-removal";
import { anchorKey } from "./links-state";
import { type CoreResourceLinks, isLocalResource, type LocalResource, type PrivateHistoryLinks } from "./links-types";
import { mutateSharedLinks } from "./links-write";

export const createCoreResourceLinks = (input: {
  open: (projectId: string) => Promise<SpaceHandle>;
  serial: <T>(key: string, action: () => Promise<T>) => Promise<T>;
  history?: PrivateHistoryLinks;
  fileReferences: <T>(projectId: string, fileId: string, run: (used: boolean) => T) => Promise<T>;
}) => {
  const ready = async (projectId: string, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    const handle = await input.open(projectId);
    await handle.store.durable();
    signal?.throwIfAborted();
    return handle;
  };
  const mutate = async (
    resource: LocalResource,
    anchors: ResourceAnchor[] | ResourceRef[],
    operation: "add" | "remove",
  ) => {
    if (!isLocalResource(resource)) throw new Error("Local resource links require a session or workspace");
    if (!Array.isArray(anchors) || anchors.length > 100) throw new Error("At most100 anchors per operation");
    for (const anchor of anchors)
      if (anchor.projectId && anchor.projectId !== resource.projectId)
        throw new Error("Resource belongs to another project");
    const local = anchors.filter(isLocalResource);
    const shared = anchors.filter((anchor) => !isLocalResource(anchor));
    if (local.length && !input.history) throw new Error("Private history links are not configured");
    return input.serial(`${resource.projectId}\0links`, async () => {
      const history = local.length ? await input.history![operation](resource, local) : [];
      const handle = await ready(resource.projectId);
      return [...history, ...(await mutateSharedLinks({ handle, resource, anchors: shared, operation }))];
    });
  };
  const links: CoreResourceLinks = {
    async readAnchors(kind, projectId, id, options = {}) {
      const shared = readSharedAnchors(
        await ready(projectId, options.signal),
        kind,
        projectId,
        id,
        options.includeIncoming,
      );
      const history = (await input.history?.readAnchors(kind, projectId, id, options)) ?? [];
      options.signal?.throwIfAborted();
      return [...new Map([...shared, ...history].map((anchor) => [anchorKey(anchor), anchor])).values()];
    },
    async relatedLocalIds(kind, projectId, anchor, options) {
      if (anchor.projectId && anchor.projectId !== projectId) return { ids: [], next: null };
      if (isLocalResource(anchor)) {
        if (!input.history) throw new Error("Private history links are not configured");
        return input.history.relatedLocalIds(kind, projectId, anchor, options);
      }
      const result = relatedSharedLocalIds(await ready(projectId, options.signal), kind, projectId, anchor, options);
      options.signal?.throwIfAborted();
      return result;
    },
    add: (resource, anchors) => mutate(resource, anchors, "add"),
    remove: (resource, anchors) => mutate(resource, anchors, "remove"),
    removeResource: (resource) =>
      input.serial(`${resource.projectId}\0links`, async () => {
        const handle = await ready(resource.projectId);
        const changes = await removeSharedResource(handle, resource);
        if (isLocalResource(resource)) changes.push(...((await input.history?.removeResource(resource)) ?? []));
        return changes;
      }),
    async hasFileReferences(projectId, fileId) {
      return links.runWithFileReferences(projectId, fileId, (used) => used);
    },
    async runWithFileReferences(projectId, fileId, run) {
      return input.serial(`${projectId}\0file-reference:${fileId}`, async () => {
        await ready(projectId);
        return input.fileReferences(projectId, fileId, run);
      });
    },
  };
  return links;
};
