import { isDeepStrictEqual } from "node:util";
import { resourceAnchorSchema } from "pst-api-contracts";
import type { Json, JsonObject, Store } from "pstdio-records";
import { historyItemId } from "../core-records/history/identity";
import { hostAnchorDetails, hostReference } from "../core-records/history/relations-host";
import { historyTarget } from "../core-records/history/relations-state";
import { projectAnchorOwner, validHostAnchor } from "../core-records/links-types";
import { coreItemReference } from "../records/references";
import type { HistoryPlan, HistoryRow } from "./private-history";

const unresolved = () => new Error("Unresolved private history reference");

const parse = (value: unknown) => {
  const anchors = resourceAnchorSchema.array().parse(value);
  if (!isDeepStrictEqual(value, anchors)) throw unresolved();
  return anchors;
};

export const privateLinks = async (store: Store, plan: HistoryPlan) => {
  const db = store.idx.db;
  db.run(`CREATE TEMP TABLE private_targets(
    published INTEGER,kind TEXT,id TEXT,device TEXT,anchors TEXT,
    PRIMARY KEY(published,kind,id,device)) WITHOUT ROWID`);
  const add = db.query("INSERT INTO temp.private_targets VALUES (?,?,?,?,?)");
  for await (const page of plan.source.privateReferences(plan.owner.id)) {
    db.transaction(() => {
      for (const row of page)
        add.run(Number(row.published), row.kind, row.record_id, row.device_id, JSON.stringify(row.anchors ?? []));
    })();
  }
  const lookup = db.query<{ device: string; anchors: string }, [number, string, string, string | null, string | null]>(
    "SELECT device,anchors FROM temp.private_targets WHERE published=? AND kind=? AND id=? AND (? IS NULL OR device=?) LIMIT 2",
  );
  const { projectId, accountId } = plan;
  const resolve = (anchor: ReturnType<typeof parse>[number], published: boolean) => {
    if (
      (anchor.type !== "session" && anchor.type !== "workspace") ||
      anchor.extensionId !== "pstdio" ||
      (anchor.projectId !== undefined && anchor.projectId !== projectId) ||
      (anchor.device && anchor.device.ownerId !== accountId)
    )
      throw unresolved();
    const device = anchor.device?.id ?? null;
    const matches = lookup.all(Number(published), `${anchor.type}s`, anchor.id, device, device);
    if (matches.length !== 1 || !matches[0]?.device) throw unresolved();
    return matches[0];
  };
  const verifyInverse = (
    target: ReturnType<typeof parse>[number],
    peer: ReturnType<typeof resolve>,
    row: HistoryRow,
    published: boolean,
  ) => {
    // The inverse projection contains only four fields. Accept it only
    // when the original direction is independently proven in this snapshot.
    const reverse = { type: target.type, id: target.id, extensionId: "pstdio", projectId };
    if (
      !isDeepStrictEqual(target, reverse) ||
      !parse(JSON.parse(peer.anchors)).some(
        (a) => a.role && `${a.type}s` === row.kind && a.id === row.id && resolve(a, published).device === row.deviceId,
      )
    )
      throw unresolved();
  };
  const addDirect = (
    links: JsonObject,
    target: ReturnType<typeof parse>[number],
    peer?: ReturnType<typeof resolve>,
  ) => {
    const reference = peer
      ? coreItemReference("core", `history-${target.type}`, historyItemId(target.type, peer.device, target.id))
      : hostReference(projectAnchorOwner(target));
    const key = `${target.role}:${reference.target}`;
    const value = {
      ...reference.details,
      ...(peer
        ? { target: JSON.parse(JSON.stringify(target)), targetDeviceId: peer.device }
        : hostAnchorDetails(projectId, target)),
      fromItem: true,
    };
    if (links[key] || !historyTarget(projectId, key, value)) throw unresolved();
    links[key] = value;
  };
  return (row: HistoryRow, raw: Json | undefined, published: boolean) => {
    const links: JsonObject = {};
    for (const target of parse(raw ?? [])) {
      const peer = validHostAnchor(projectAnchorOwner(target), projectId) ? undefined : resolve(target, published);
      if (!target.role) {
        if (!peer) throw unresolved();
        verifyInverse(target, peer, row, published);
        continue;
      }
      addDirect(links, target, peer);
    }
    return Object.keys(links).length ? { links } : {};
  };
};
export type PrivateLinks = Awaited<ReturnType<typeof privateLinks>>;
