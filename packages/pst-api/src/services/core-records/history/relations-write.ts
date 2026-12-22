import { resourceAnchorSchema } from "pst-api-contracts";
import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";
import { canonicalJson } from "pst-sync-contracts";
import type { JsonObject } from "pstdio-records";
import { joinPath } from "pstdio-records";
import { authorChanges } from "../../records/author";
import { coreItemReference } from "../../records/references";
import {
  isLocalResource,
  isPrivateHostAnchor,
  type LocalLinkChange,
  type LocalResource,
  projectAnchorOwner,
} from "../links-types";
import { historyItemId } from "./identity";
import { changeHostAnchor } from "./relations-host";
import type { HistoryLinkOwnership } from "./relations-owner";
import { historyAddress, historyLinksIn } from "./relations-state";
import { type HistoryLinkBinding, type HistoryRelationInput, localHistorySource } from "./relations-types";

export const writeHistoryLinks = async (bound: HistoryLinkBinding, links: JsonObject) => {
  const previous = historyLinksIn(bound.row?.val ?? {});
  const set = Object.fromEntries(
    Object.entries(links)
      .filter(([key, value]) => canonicalJson(previous[key] ?? null) !== canonicalJson(value))
      .map(([key, value]) => [joinPath("links", key), value]),
  );
  const unset = Object.keys(previous)
    .filter((key) => !(key in links))
    .map((key) => joinPath("links", key));
  if (!Object.keys(set).length && !unset.length) return;
  authorChanges(
    bound.handle,
    [{ id: historyAddress(bound.source), kind: `core/history-${bound.source.kind}`, set, unset }],
    { actor: "core.history.links" },
  );
  await bound.handle.store.durable();
  bound.row = bound.handle.store.get(historyAddress(bound.source));
};

const replaceOtherRoles = (links: JsonObject, key: string, address: string) => {
  let replaced = false;
  for (const existing of Object.keys(links)) {
    if (existing === key || existing.slice(existing.indexOf(":") + 1) !== address) continue;
    delete links[existing];
    replaced = true;
  }
  return replaced;
};
export const createHistoryLinkWrites = (input: HistoryRelationInput, ownership: HistoryLinkOwnership) => {
  const admit = async (resource: LocalResource, options?: { create?: boolean }) => {
    const source = localHistorySource(input.deviceId, resource);
    if (!options?.create && !ownership.sourceRow(source)) return;
    const bound = await ownership.resolve(source, { write: true, create: options?.create });
    if (!bound) throw new Error("History source is unavailable");
    await ownership.ensureDescriptor(bound);
  };
  const applyAnchor = (
    resource: LocalResource,
    links: JsonObject,
    raw: ResourceRef,
    operation: "add" | "remove" | "upsert",
    reverse = false,
  ) => {
    const anchor = resourceAnchorSchema.parse(raw);
    const role = anchor.role ?? "context";
    if (anchor.projectId && anchor.projectId !== resource.projectId)
      throw new Error("Resource belongs to another project");
    if (isPrivateHostAnchor(projectAnchorOwner(anchor)))
      return changeHostAnchor(resource, links, anchor, operation, reverse);
    if (!isLocalResource(anchor) || reverse) throw new Error("Invalid private history target");
    const target = { ...anchor, projectId: resource.projectId, extensionId: "pstdio" };
    const targetDeviceId = target.device?.id ?? input.deviceId;
    const reference = coreItemReference(
      "core",
      `history-${target.type}`,
      historyItemId(target.type, targetDeviceId, target.id),
    );
    const address = reference.target;
    if (operation !== "remove") {
      const key = `${role}:${address}`;
      const value = {
        ...reference.details,
        target: JSON.parse(JSON.stringify(target)),
        targetDeviceId,
        fromItem: true,
      };
      const replaced = operation === "upsert" && replaceOtherRoles(links, key, address);
      if (!replaced && canonicalJson(links[key] ?? null) === canonicalJson(value)) return [];
      links[key] = value;
      return [{ source: resource, target: { ...target, role } }];
    }
    return Object.keys(links)
      .filter((key) => key.slice(key.indexOf(":") + 1) === address)
      .map((key) => {
        const removedRole = key.slice(0, key.indexOf(":")) as ResourceAnchor["role"];
        delete links[key];
        return { source: resource, target: { ...target, role: removedRole } };
      });
  };
  const mutate = async (
    resource: LocalResource,
    anchors: ResourceAnchor[] | ResourceRef[],
    operation: "add" | "remove" | "upsert",
    reverse = false,
  ) => {
    const source = localHistorySource(input.deviceId, resource);
    const existing = await ownership.resolve(source);
    if (operation === "remove" && (!existing?.row || existing.row.vdeleted)) return [];
    const bound = await ownership.resolve(source, { write: true });
    if (!bound) throw new Error("History source is unavailable");
    await ownership.ensureDescriptor(bound);
    const links = structuredClone(historyLinksIn(bound.row?.val ?? {}));
    const changes: LocalLinkChange[] = anchors.flatMap<LocalLinkChange>((raw) =>
      applyAnchor(resource, links, raw, operation, reverse),
    );
    if (changes.length) await writeHistoryLinks(bound, links);
    return changes;
  };
  return {
    admit,
    fromHost: (resource: LocalResource, anchor: ResourceAnchor, operation: "remove" | "upsert") =>
      mutate(resource, [anchor], operation, true),
    upsert: (resource: LocalResource, anchors: ResourceAnchor[]) => mutate(resource, anchors, "upsert"),
    add: (resource: LocalResource, anchors: ResourceAnchor[]) => mutate(resource, anchors, "add"),
    remove: (resource: LocalResource, anchors: ResourceRef[]) => mutate(resource, anchors, "remove"),
  };
};
