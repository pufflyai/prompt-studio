import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import type { Change, RefRow } from "pstdio-records";
import { authorChanges } from "../records/author";
import { localId } from "../records/identity";
import { localReferenceTarget } from "../records/references";
import type { SpaceHandle } from "../records/service";
import { itemAnchor, itemLinks, linkedAddress, linkFlags, linkObject, linkPointer } from "./links-state";
import { isLocalResource, type LocalLinkChange, type LocalResource } from "./links-types";

const nativeAddress = (ref: ResourceRef) =>
  isLocalResource(ref) || (ref.type === "file" && ref.extensionId === "pstdio");
const addressOf = (handle: SpaceHandle, ref: LocalResource) =>
  nativeAddress(ref) ? `${ref.type}:${ref.id}` : linkedAddress(handle.store, ref);
const standardRole = (role: string) => ["primary", "context", "source", "result"].includes(role);
const endpoint = (handle: SpaceHandle, projectId: string, id: string) => {
  const row = handle.store.get(id);
  const owner = row?.kind.slice(0, row.kind.indexOf("/")) ?? id.slice(0, id.indexOf(":"));
  return { type: row?.kind.slice(owner.length + 1) ?? "record", id: localId(owner, id), extensionId: owner, projectId };
};
const planReference = (handle: SpaceHandle, resource: LocalResource, address: string, ref: RefRow) => {
  if (!standardRole(ref.role)) return undefined;
  const row = handle.store.get(ref.src);
  if (!row || row.vdeleted || row.kind.startsWith("core/")) return undefined;
  const { field, links } = itemLinks(handle, row);
  const key = `${ref.role}:${ref.dst}`;
  const value = links[key];
  if (!field || !value) return undefined;
  const { role, ...item } = itemAnchor(resource.projectId, row, ref.role, value);
  const source = ref.src === address ? resource : item;
  const local = localReferenceTarget(value, ref.dst);
  let target: ResourceRef = resource;
  if (ref.dst !== address) {
    const stored = resourceAnchorSchema.safeParse(linkObject(value)?.target);
    target = endpoint(handle, resource.projectId, ref.dst);
    if (stored.success) target = stored.data;
    if (local) target = { ...local, projectId: resource.projectId, extensionId: "pstdio" };
  }
  const flags = linkFlags(value);
  const events: LocalLinkChange[] = [];
  if (flags.fromItem) events.push({ source, target: { ...target, role } });
  if (flags.fromTarget) events.push({ source: target, target: { ...source, role } });
  return { change: { id: row.id, kind: row.kind, unset: [linkPointer(field, key)] } satisfies Change, events };
};

/** A missing local copy does nothing. Only an explicit deletion invokes this cleanup. */
export const removeSharedResource = async (handle: SpaceHandle, resource: LocalResource) => {
  const address = addressOf(handle, resource);
  const events: LocalLinkChange[] = [];
  for (const dir of ["in", "out"] as const) {
    let after: [string, string, string] | undefined;
    do {
      const page = handle.store.referencePage({ id: address, dir, limit: 200, after });
      const groups = new Map<string, Change>();
      for (const ref of page.rows) {
        const plan = planReference(handle, resource, address, ref);
        if (!plan) continue;
        const previous = groups.get(plan.change.id);
        if (previous) previous.unset!.push(...plan.change.unset);
        else groups.set(plan.change.id, plan.change);
        events.push(...plan.events);
      }
      const changes = [...groups.values()];
      for (let i = 0; i < changes.length; i += 16) {
        authorChanges(handle, changes.slice(i, i + 16), { actor: "core.links" });
        await handle.store.durable();
      }
      after = page.next ?? undefined;
    } while (after);
  }
  return events;
};

import { resourceAnchorSchema } from "pst-api-contracts";
