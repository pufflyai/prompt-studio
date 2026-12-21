import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";
import type { Change, Json } from "pstdio-records";
import { authorChanges } from "../records/author";
import type { SpaceHandle } from "../records/service";
import { itemAnchor, itemLinks, linkedItem, linkFlags, linkObject, linkPointer } from "./links-state";
import type { LocalLinkChange, LocalResource } from "./links-types";

const updateEntry = (input: {
  change: Change;
  field: string;
  key: string;
  resource: LocalResource;
  anchor: ResourceRef;
  previous?: Json;
  operation: "add" | "remove";
}) => {
  const { change, resource, anchor, previous, operation } = input;
  const path = linkPointer(input.field, input.key);
  if (
    change.unset?.includes(path) ||
    change.unset?.includes(`${path}/fromTarget`) ||
    change.set?.[`${path}/fromTarget`] === true
  )
    return false;
  const flags = linkFlags(previous);
  if (flags.fromTarget === (operation === "add")) return false;
  if (operation === "add") {
    change.set ??= {};
    change.set[`${path}/localTarget`] = { type: resource.type, id: resource.id };
    change.set[`${path}/item`] = JSON.parse(JSON.stringify(anchor));
    change.set[`${path}/fromTarget`] = true;
    if (flags.fromItem && linkObject(previous)?.fromItem !== true) change.set[`${path}/fromItem`] = true;
  } else {
    change.unset ??= [];
    change.unset.push(flags.fromItem ? `${path}/fromTarget` : path);
  }
  return true;
};

/** Only the item side persists; logical local→item and item→local flags remain independent. */
export const mutateSharedLinks = async (input: {
  handle: SpaceHandle;
  resource: LocalResource;
  anchors: ResourceAnchor[] | ResourceRef[];
  operation: "add" | "remove";
}) => {
  const { handle, resource, operation } = input;
  const target = `${resource.type}:${resource.id}`;
  const changes = new Map<string, Change>();
  const events: LocalLinkChange[] = [];
  for (const anchor of input.anchors) {
    const row = linkedItem(handle, resource.projectId, anchor, operation === "add");
    if (!row) continue;
    const { field, links } = itemLinks(handle, row);
    if (!field) throw new Error("Linked item has no declared reference field");
    const change = changes.get(row.id) ?? { id: row.id, kind: row.kind };
    const keys =
      operation === "add"
        ? [`${("role" in anchor && anchor.role) || "context"}:${target}`]
        : Object.keys(links).filter((key) => key.slice(key.indexOf(":") + 1) === target);
    for (const key of keys) {
      if (
        operation === "remove" &&
        itemAnchor(resource.projectId, row, key.slice(0, key.indexOf(":")), links[key]).type !== anchor.type
      )
        continue;
      if (!updateEntry({ change, field, key, resource, anchor, previous: links[key], operation })) continue;
      changes.set(row.id, change);
      events.push({
        source: resource,
        target: { ...anchor, role: key.slice(0, key.indexOf(":")) as ResourceAnchor["role"] },
      });
    }
  }
  if (changes.size) {
    authorChanges(handle, [...changes.values()], { actor: "core.links" });
    await handle.store.durable();
  }
  return events;
};
