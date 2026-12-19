import type { HistorySourceOwner } from "pstdio-db/sqlite";
import { ownerKey } from "../../records/identity";
import type { SpaceHandle } from "../../records/service";
import type { RecordsOwner } from "../../records/types";
import { linkObject } from "../links-state";
import { historyOwnerKey } from "./identity";
import {
  compareHistoryReferenceCursors,
  type HistoryReference,
  type HistoryReferenceCursor,
  historyReferenceCursor,
} from "./relations-cursors";
import type { HistoryLinkOwnership } from "./relations-owner";
import type { createHistoryRemoval } from "./relations-removal";
import { historyLinksIn, historyRoles, historySourceIn, historyTarget } from "./relations-state";
import type { HistoryLinkSource, HistoryRelationInput } from "./relations-types";

type Namespace = { owner: RecordsOwner; handle: SpaceHandle };
type Witness = Namespace & { ref: HistoryReference };
export const createHistoryRepair = (
  input: HistoryRelationInput,
  ownership: HistoryLinkOwnership,
  removal: ReturnType<typeof createHistoryRemoval>,
) => {
  const namespaces = async (projectId: string, owner?: HistorySourceOwner, signal?: AbortSignal) => {
    const result: Namespace[] = [];
    const local = ownership.unclaimedOwner(projectId);
    const requested: RecordsOwner[] = owner ? [ownership.privateOwner(projectId, owner), local] : [local];
    for (const space of requested) {
      signal?.throwIfAborted();
      if (!input.exists(space)) continue;
      const handle = await input.open(space);
      signal?.throwIfAborted();
      result.push({ owner: space, handle });
    }
    return result;
  };
  const sourceAllowed = (source: HistoryLinkSource, namespace: RecordsOwner, exact?: HistorySourceOwner) => {
    if (source.deviceId !== input.deviceId) return namespace.space?.type === "private";
    const claim = ownership.claimed(source);
    if (namespace.space?.type === "private")
      return !!claim && ownerKey(ownership.privateOwner(source.projectId, claim.owner)) === ownerKey(namespace);
    return !claim || !exact || historyOwnerKey(claim.owner) === historyOwnerKey(exact);
  };
  const targetFor = (projectId: string, witness: Witness, exact?: HistorySourceOwner) => {
    const row = witness.handle.store.get(witness.ref.src);
    if (!row || row.vdeleted) return undefined;
    const source = historySourceIn(projectId, row);
    if (!source || !sourceAllowed(source, witness.owner, exact)) return undefined;
    const key = `${witness.ref.role}:${witness.ref.dst}`;
    const value = historyLinksIn(row.val)[key];
    const target = historyTarget(projectId, key, value);
    const deviceId = linkObject(value)?.targetDeviceId;
    if (!target || typeof deviceId !== "string") return undefined;
    return { projectId, kind: target.type as HistoryLinkSource["kind"], entityId: target.id, deviceId };
  };
  const terminal = async (source: HistoryLinkSource, exact?: HistorySourceOwner) => {
    const claim = source.deviceId === input.deviceId ? ownership.claimed(source) : undefined;
    if (exact && claim && historyOwnerKey(exact) !== historyOwnerKey(claim.owner)) return false;
    if (source.deviceId === input.deviceId && input.local.history.change(source.kind, source.entityId)?.deleted)
      return true;
    const owner = exact ?? claim?.owner;
    const privateState = owner
      ? await ownership.bind(source, ownership.privateOwner(source.projectId, owner))
      : undefined;
    if (privateState?.row?.deleted && privateState.row.kind === `core/history-${source.kind}`) return true;
    if (source.deviceId !== input.deviceId || claim) return false;
    const local = await ownership.local(source);
    return !!local?.row?.deleted && local.row.kind === `core/history-${source.kind}`;
  };
  const targetPage = (spaces: Namespace[], after?: HistoryReferenceCursor) => {
    const candidates = new Map<string, HistoryReferenceCursor>();
    const witnesses: Witness[] = [];
    let more = false;
    for (const space of spaces) {
      for (const kind of ["session", "workspace"]) {
        const page = space.handle.store.referenceTargetPage({
          prefix: "core:history-item-",
          owner: "core",
          kind: `core/history-${kind}`,
          limit: 200,
          after,
        });
        for (const cursor of page.scanned) candidates.set(JSON.stringify(cursor), cursor);
        for (const ref of page.rows) witnesses.push({ ...space, ref });
        more ||= page.next !== null;
      }
    }
    const ordered = [...candidates.values()].sort(compareHistoryReferenceCursors);
    const selected = ordered.slice(0, 200);
    const last = selected.at(-1);
    // Include every namespace's witness tied at the global cut, before advancing its shared cursor.
    return {
      witnesses: last
        ? witnesses.filter(({ ref }) => compareHistoryReferenceCursors(historyReferenceCursor(ref), last) <= 0)
        : [],
      next: (more || ordered.length > 200) && last ? last : null,
    };
  };
  const repairWitnesses = async (
    projectId: string,
    exact: HistorySourceOwner | undefined,
    witnesses: Witness[],
    signal?: AbortSignal,
  ) => {
    const repaired = new Set<string>();
    for (const witness of witnesses) {
      signal?.throwIfAborted();
      if (repaired.has(witness.ref.dst)) continue;
      const target = targetFor(projectId, witness, exact);
      if (!target || !(await terminal(target, exact))) continue;
      signal?.throwIfAborted();
      const claim = target.deviceId === input.deviceId ? ownership.claimed(target) : undefined;
      await removal.purge(target, exact ?? claim?.owner, { collectChanges: false, signal });
      signal?.throwIfAborted();
      const local = target.deviceId === input.deviceId ? await ownership.local(target) : undefined;
      signal?.throwIfAborted();
      if (local?.row && !local.row.vdeleted) await removal.retire(local);
      signal?.throwIfAborted();
      repaired.add(witness.ref.dst);
    }
  };
  const repair = async (projectId: string, exact?: HistorySourceOwner, options: { signal?: AbortSignal } = {}) => {
    const { signal } = options;
    signal?.throwIfAborted();
    const spaces = await namespaces(projectId, exact, signal);
    let after: HistoryReferenceCursor | undefined;
    while (true) {
      signal?.throwIfAborted();
      const page = await input.admission.fresh(projectId, async () => {
        signal?.throwIfAborted();
        const page = targetPage(spaces, after);
        await repairWitnesses(projectId, exact, page.witnesses, signal);
        signal?.throwIfAborted();
        return page;
      });
      signal?.throwIfAborted();
      if (!page.next) return;
      after = page.next;
    }
  };
  const repairDirection = async (
    space: Namespace,
    projectId: string,
    exact: HistorySourceOwner,
    query: { id: string; role: string; dir: "in" | "out" },
  ) => {
    let after: [string, string, string] | undefined;
    do {
      const page = await input.admission.fresh(projectId, async () => {
        const page = space.handle.store.referencePage({
          ...query,
          limit: 200,
          after,
          ...(query.dir === "out" && { dstPrefix: "core:history-item-" }),
        });
        await repairWitnesses(
          projectId,
          exact,
          page.rows.map((ref) => ({ ...space, ref })),
        );
        return page;
      });
      after = page.next ?? undefined;
    } while (after);
  };
  const repairChanged = async (projectId: string, exact: HistorySourceOwner, ids: readonly string[]) => {
    const spaces = await namespaces(projectId, exact);
    for (const id of ids) {
      if (!id.startsWith("core:history-item-")) continue;
      for (const space of spaces)
        for (const role of historyRoles)
          for (const dir of ["in", "out"] as const) await repairDirection(space, projectId, exact, { id, role, dir });
    }
  };
  return { repair, repairChanged };
};
