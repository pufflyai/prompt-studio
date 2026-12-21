import type { ResourceAnchor, ResourceRef } from "pst-api-contracts/extension-kernel";
import { requestHash } from "../records/identity";
import { localReferenceTarget } from "../records/references";
import type { SpaceHandle } from "../records/service";
import { anchorKey, itemAnchor, itemLinks, linkedItem, linkFlags } from "./links-state";
import type { LocalKind } from "./links-types";

const roles = new Set(["primary", "context", "source", "result"]);
export const readSharedAnchorPage = (
  handle: SpaceHandle,
  kind: LocalKind,
  projectId: string,
  id: string,
  includeIncoming = false,
  after?: [string, string, string],
) => {
  const found = new Map<string, ResourceAnchor>();
  const page = handle.store.referencePage({ id: `${kind}:${id}`, dir: "in", limit: 200, after });
  for (const ref of page.rows) {
    if (!roles.has(ref.role)) continue;
    const row = handle.store.get(ref.src);
    if (!row || row.vdeleted) continue;
    const value = itemLinks(handle, row).links[`${ref.role}:${ref.dst}`];
    const flags = linkFlags(value);
    if (!flags.fromTarget && !(includeIncoming && flags.fromItem)) continue;
    const anchor = itemAnchor(projectId, row, ref.role, value);
    found.set(anchorKey(anchor), anchor);
  }
  return { anchors: [...found.values()], next: page.next };
};
export const readSharedAnchors = (
  handle: SpaceHandle,
  kind: LocalKind,
  projectId: string,
  id: string,
  includeIncoming = false,
) => {
  const found = new Map<string, ResourceAnchor>();
  let after: [string, string, string] | undefined;
  do {
    const page = readSharedAnchorPage(handle, kind, projectId, id, includeIncoming, after);
    for (const anchor of page.anchors) found.set(anchorKey(anchor), anchor);
    after = page.next ?? undefined;
  } while (after);
  return [...found.values()];
};

const decode = (scope: string, token?: string) => {
  if (!token) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString());
  } catch {
    throw new Error("Invalid related resource cursor");
  }
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    value[0] !== scope ||
    !Array.isArray(value[1]) ||
    value[1].length !== 3 ||
    value[1].some((part: unknown) => typeof part !== "string")
  )
    throw new Error("Related resource cursor belongs to another query");
  return value[1] as [string, string, string];
};
export const relatedSharedLocalIds = (
  handle: SpaceHandle,
  kind: LocalKind,
  projectId: string,
  anchor: ResourceRef,
  options: { limit: number; after?: string; direction?: "outgoing" | "incoming" | "both" },
) => {
  const row = linkedItem(handle, projectId, anchor);
  if (!row) return { ids: [], next: null };
  const direction = options.direction ?? "outgoing";
  const scope = requestHash([projectId, kind, row.id, anchor.type, direction]);
  const page = handle.store.referencePage({
    id: row.id,
    dir: "out",
    dstPrefix: `${kind}:`,
    limit: options.limit,
    after: decode(scope, options.after),
  });
  const ids = new Set<string>();
  const { links } = itemLinks(handle, row);
  for (const ref of page.rows) {
    const value = links[`${ref.role}:${ref.dst}`];
    const target = localReferenceTarget(value, ref.dst);
    if (!target || target.type !== kind || !roles.has(ref.role)) continue;
    if (itemAnchor(projectId, row, ref.role, value).type !== anchor.type) continue;
    const flags = linkFlags(value);
    if ((direction !== "incoming" && flags.fromTarget) || (direction !== "outgoing" && flags.fromItem))
      ids.add(target.id);
  }
  return {
    ids: [...ids],
    next: page.next ? Buffer.from(JSON.stringify([scope, page.next])).toString("base64url") : null,
  };
};
