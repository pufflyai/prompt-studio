import type { ResourceRef } from "pst-api-contracts/extension-kernel";
import type { HistorySourceOwner } from "pst-db/sqlite";
import { ownerKey } from "../../records/identity";
import type { SpaceHandle } from "../../records/service";
import type { RecordsOwner } from "../../records/types";
import type { LocalKind } from "../links-types";
import { hostReference } from "./relations-host";
import type { HistoryLinkOwnership } from "./relations-owner";
import { historyAddress, historyLinksIn, historyRoles, historySourceIn, historyTarget } from "./relations-state";
import type { HistoryLinkBinding, HistoryLinkSource, HistoryRelationInput } from "./relations-types";

export const createHistoryIncoming = (input: HistoryRelationInput, ownership: HistoryLinkOwnership) => {
  type Target = HistoryLinkSource | { projectId: string; address: string };
  const targetAddress = (target: Target) => ("kind" in target ? historyAddress(target) : target.address);
  const namespaces = async (target: Target, exact?: HistorySourceOwner) => {
    const scope = await ownership.namespaces(target, exact);
    const handles: { owner: RecordsOwner; handle: SpaceHandle }[] = [];
    for (const owner of [scope.privateSpace, scope.localSpace]) {
      if (!owner || !input.exists(owner)) continue;
      const handle = await input.open(owner);
      await handle.store.durable();
      handles.push({ owner, handle });
    }
    return { ...scope, handles };
  };
  const authoritative = async (
    source: HistoryLinkSource,
    owner: RecordsOwner,
    scopeKey: string | null,
    cleanup = false,
  ) => {
    if (source.deviceId !== input.deviceId) return owner.space?.type === "private";
    const claim = ownership.claimed(source);
    const change = input.local.history.change(source.kind, source.entityId);
    if (change?.deleted && !cleanup) return false;
    if (owner.space?.type === "local-unclaimed") {
      if (!claim || !scopeKey) return true;
      return ownerKey(ownership.privateOwner(source.projectId, claim.owner)) === scopeKey;
    }
    if (!claim || owner.space?.type !== "private") return false;
    const exact = ownership.privateOwner(source.projectId, claim.owner);
    if (exact.space.userId !== owner.space.userId) return false;
    if (cleanup) return true;
    const local = await ownership.local(source);
    return !local?.row || local.row.vdeleted;
  };
  type Candidate = { owner: RecordsOwner; roles: Set<string> };
  type PageOptions = {
    target: Target;
    limit: number;
    after?: string;
    kind?: LocalKind;
    exactOwner?: HistorySourceOwner;
    cleanup?: boolean;
  };
  const collect = (scope: Awaited<ReturnType<typeof namespaces>>, options: PageOptions) => {
    const address = targetAddress(options.target);
    const candidates = new Map<string, Map<SpaceHandle, Candidate>>();
    let more = false;
    for (const { owner, handle } of scope.handles) {
      for (const role of historyRoles) {
        // Bound index candidates before kind/authority checks, so filtered pages may be short.
        const found = handle.store.referencePage({
          id: address,
          dir: "in",
          role,
          limit: options.limit,
          after: options.after ? [role, options.after, address] : undefined,
        });
        more ||= found.next !== null;
        for (const ref of found.rows) {
          const byHandle = candidates.get(ref.src) ?? new Map<SpaceHandle, Candidate>();
          candidates.set(ref.src, byHandle);
          const candidate = byHandle.get(handle) ?? { owner, roles: new Set<string>() };
          byHandle.set(handle, candidate);
          candidate.roles.add(role);
        }
      }
    }
    const ids = [...candidates.keys()].sort();
    return { candidates, selected: ids.slice(0, options.limit), more: more || ids.length > options.limit };
  };
  const keysFor = (row: NonNullable<HistoryLinkBinding["row"]>, candidate: Candidate, options: PageOptions) => {
    const links = historyLinksIn(row.val);
    const address = targetAddress(options.target);
    return [...candidate.roles]
      .map((role) => `${role}:${address}`)
      .filter((key) => {
        const anchor = historyTarget(options.target.projectId, key, links[key]);
        return !!anchor;
      });
  };
  const resolveRows = async (
    scope: Awaited<ReturnType<typeof namespaces>>,
    found: ReturnType<typeof collect>,
    options: PageOptions,
  ) => {
    const rows: { binding: HistoryLinkBinding; keys: string[] }[] = [];
    const resolve = async (id: string, handle: SpaceHandle, candidate: Candidate) => {
      const row = handle.store.get(id);
      if (!row || row.vdeleted) return;
      const source = historySourceIn(options.target.projectId, row);
      if (!source || (options.kind && options.kind !== source.kind)) return;
      if (!(await authoritative(source, candidate.owner, scope.key, options.cleanup))) return;
      const keys = keysFor(row, candidate, options);
      if (keys.length) rows.push({ binding: { source, owner: candidate.owner, handle, row }, keys });
    };
    for (const id of found.selected) {
      for (const [handle, candidate] of found.candidates.get(id)!) {
        await resolve(id, handle, candidate);
      }
    }
    return rows;
  };
  const page = async (options: PageOptions, scope: Awaited<ReturnType<typeof namespaces>>) => {
    if (!Number.isInteger(options.limit) || options.limit < 1 || options.limit > 200)
      throw new Error("History reference page accepts 1 to 200 rows");
    const found = collect(scope, options);
    return {
      rows: await resolveRows(scope, found, options),
      scanned: found.selected,
      next: found.more && found.selected.length ? found.selected.at(-1)! : null,
      key: scope.key,
    };
  };
  const direct = async (source: HistoryLinkSource, scope: Awaited<ReturnType<typeof namespaces>>) => {
    if (source.deviceId === input.deviceId && input.local.history.change(source.kind, source.entityId)?.deleted)
      return undefined;
    if (source.deviceId === input.deviceId) {
      const local = await ownership.local(source);
      if (local?.row && !local.row.vdeleted && (await authoritative(source, local.owner, scope.key))) return local;
    }
    if (!scope.privateSpace) return undefined;
    const bound = await ownership.bind(source, scope.privateSpace);
    if (!bound?.row || bound.row.vdeleted) return undefined;
    const actual = historySourceIn(source.projectId, bound.row);
    if (!actual || historyAddress(actual) !== historyAddress(source))
      throw new Error("History source identity changed");
    return bound;
  };
  const forTarget = async (target: HistoryLinkSource, exact?: HistorySourceOwner) => {
    const scope = await namespaces(target, exact);
    return {
      key: scope.key,
      direct: () => direct(target, scope),
      page: (options: Omit<PageOptions, "target" | "exactOwner">) => page({ ...options, target }, scope),
    };
  };
  const forHost = async (projectId: string, anchor: ResourceRef) => {
    const target = { projectId, address: hostReference(anchor).target };
    const scope = await namespaces(target);
    return {
      key: scope.key,
      page: (options: Pick<PageOptions, "limit" | "after" | "kind">) => page({ ...options, target }, scope),
    };
  };
  return { forTarget, forHost };
};

export type HistoryIncoming = ReturnType<typeof createHistoryIncoming>;
