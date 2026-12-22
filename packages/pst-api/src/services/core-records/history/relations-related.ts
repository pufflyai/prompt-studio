import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import { requestHash } from "../../records/identity";
import { linkFlags, linkObject } from "../links-state";
import { isPrivateHostAnchor, type LocalKind, validHostAnchor } from "../links-types";
import type { HistoryIncoming } from "./relations-incoming";
import { historyAddress, historyLinksIn, historyTarget } from "./relations-state";
import type { HistoryLinkSource, HistoryRelationInput } from "./relations-types";

type RelatedOptions = {
  limit: number;
  after?: string;
  signal?: AbortSignal;
  direction?: "outgoing" | "incoming" | "both";
};
const decode = (key: string, token?: string) => {
  if (!token) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(token, "base64url").toString());
  } catch {
    throw new Error("Invalid related history cursor");
  }
  if (!Array.isArray(value) || value.length !== 3 || value[0] !== 1 || value[1] !== key || typeof value[2] !== "string")
    throw new Error("Cursor belongs to another related history query");
  return value[2] as string;
};

export const createRelatedHistory = (input: HistoryRelationInput, incoming: HistoryIncoming) => {
  type Reader = Awaited<ReturnType<HistoryIncoming["forTarget"]>>;
  const fromTarget = async (reader: Reader, target: HistoryLinkSource, kind: LocalKind, after?: string) => {
    const rows = new Map<string, string>();
    const direct = await reader.direct();
    for (const [key, value] of Object.entries(historyLinksIn(direct?.row?.val ?? {}))) {
      const related = historyTarget(target.projectId, key, value);
      if (!related || related.type !== kind || linkObject(value)?.targetDeviceId !== input.deviceId) continue;
      const address = historyAddress({ ...target, kind, entityId: related.id, deviceId: input.deviceId });
      if (!after || address > after) rows.set(address, related.id);
    }
    return rows;
  };
  const toTarget = async (reader: Reader, kind: LocalKind, limit: number, after?: string) => {
    const page = await reader.page({ kind, limit, after });
    const rows = new Map<string, string>();
    for (const { binding } of page.rows)
      if (binding.source.deviceId === input.deviceId) rows.set(historyAddress(binding.source), binding.source.entityId);
    return { rows, scanned: page.scanned, more: page.next !== null };
  };
  const hostIds = async (kind: LocalKind, projectId: string, anchor: ResourceRef, options: RelatedOptions) => {
    if (!validHostAnchor(anchor, projectId)) return { ids: [], next: null };
    const scope = await incoming.forHost(projectId, anchor);
    const direction = options.direction ?? "outgoing";
    const key = requestHash([projectId, kind, anchor.type, anchor.id, direction, scope.key]);
    const page = await scope.page({ kind, limit: options.limit, after: decode(key, options.after) });
    options.signal?.throwIfAborted();
    const ids = page.rows.flatMap(({ binding, keys }) => {
      if (binding.source.deviceId !== input.deviceId) return [];
      const links = historyLinksIn(binding.row!.val);
      return keys.some((k) => {
        const flags = linkFlags(links[k]);
        return (direction !== "incoming" && flags.fromItem) || (direction !== "outgoing" && flags.fromTarget);
      })
        ? [binding.source.entityId]
        : [];
    });
    return { ids, next: page.next ? Buffer.from(JSON.stringify([1, key, page.next])).toString("base64url") : null };
  };
  return async (kind: LocalKind, projectId: string, anchor: ResourceRef, options: RelatedOptions) => {
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 200)
      throw new Error("History reference page accepts 1 to 200 rows");
    options.signal?.throwIfAborted();
    if (isPrivateHostAnchor(anchor)) return hostIds(kind, projectId, anchor, options);
    const target: HistoryLinkSource = {
      projectId,
      kind: anchor.type as LocalKind,
      entityId: anchor.id,
      deviceId: anchor.device?.id ?? input.deviceId,
    };
    const scope = await incoming.forTarget(target);
    const direction = options.direction ?? "outgoing";
    const key = requestHash([projectId, kind, target, direction, scope.key]);
    const after = decode(key, options.after);
    const found = direction === "outgoing" ? new Map<string, string>() : await fromTarget(scope, target, kind, after);
    const page =
      direction === "incoming"
        ? { rows: new Map<string, string>(), scanned: [], more: false }
        : await toTarget(scope, kind, options.limit, after);
    for (const [address, id] of page.rows) found.set(address, id);
    const candidates = [...new Set([...page.scanned, ...found.keys()])].sort();
    const selected = candidates.slice(0, options.limit);
    const last = selected.at(-1);
    const more = page.more || candidates.length > options.limit;
    options.signal?.throwIfAborted();
    return {
      ids: selected.flatMap((id) => (found.has(id) ? [found.get(id)!] : [])),
      next: more && last ? Buffer.from(JSON.stringify([1, key, last])).toString("base64url") : null,
    };
  };
};
