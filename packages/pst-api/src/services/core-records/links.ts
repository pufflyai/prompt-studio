import { legacyResourceOwner } from "pst-api-contracts/extension-host";
import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";
import type { SpaceHandle } from "../records/service";
import { readSharedAnchors, relatedSharedLocalIds } from "./links-read";
import { removeSharedResource } from "./links-removal";
import { anchorKey } from "./links-state";
import {
  type CoreResourceLinks,
  isHistoryAnchor,
  isLocalResource,
  type LocalResource,
  type PrivateHistoryLinks,
  projectAnchorOwner,
} from "./links-types";
import { mutateSharedLinks } from "./links-write";
import type { createProjectLinkAdmission } from "./project-link-admission";

export const createCoreResourceLinks = (input: {
  open: (projectId: string) => Promise<SpaceHandle>;
  serial: <T>(key: string, action: () => Promise<T>) => Promise<T>;
  admission: ReturnType<typeof createProjectLinkAdmission>;
  history?: PrivateHistoryLinks;
  touchSource: CoreResourceLinks["touchSource"];
  fileReferences: <T>(projectId: string, fileId: string, run: (used: boolean) => T) => Promise<T>;
}) => {
  const { admission } = input;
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
    const local = anchors.filter((anchor) => isHistoryAnchor(projectAnchorOwner(anchor)));
    const shared = anchors
      .filter((anchor) => !isHistoryAnchor(projectAnchorOwner(anchor)))
      .map((anchor) => ({ ...anchor, extensionId: legacyResourceOwner(anchor) }));
    if (local.length && !input.history) throw new Error("Private history links are not configured");
    return admission.run(resource.projectId, async () => {
      const history = local.length ? await input.history![operation](resource, local) : [];
      const handle = await ready(resource.projectId);
      const changes = [...history, ...(await mutateSharedLinks({ handle, resource, anchors: shared, operation }))];
      if (changes.length) input.touchSource(resource);
      return changes;
    });
  };
  const links: CoreResourceLinks = {
    touchSource: input.touchSource,
    withSourceAdmission(resource, run, options) {
      if (!isLocalResource(resource)) return Promise.reject(new Error("Source requires a session or workspace"));
      return admission.run(resource.projectId, async () => {
        await input.history?.admit(resource, options);
        return run();
      });
    },
    readAnchors: (kind, projectId, id, options = {}) =>
      admission.run(projectId, async () => {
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
      }),
    relatedLocalIds: (kind, projectId, anchor, options) =>
      admission.run(projectId, async () => {
        if (anchor.projectId && anchor.projectId !== projectId) return { ids: [], next: null };
        const target = projectAnchorOwner(anchor);
        if (isHistoryAnchor(target)) {
          if (!input.history) throw new Error("Private history links are not configured");
          return input.history.relatedLocalIds(kind, projectId, target, options);
        }
        const result = relatedSharedLocalIds(
          await ready(projectId, options.signal),
          kind,
          projectId,
          { ...anchor, extensionId: legacyResourceOwner(anchor) },
          options,
        );
        options.signal?.throwIfAborted();
        return result;
      }),
    add: (resource, anchors) => mutate(resource, anchors, "add"),
    remove: (resource, anchors) => mutate(resource, anchors, "remove"),
    removeResource: (resource) =>
      admission.run(resource.projectId, async () => {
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
