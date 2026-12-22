import type { Database } from "bun:sqlite";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { ResourceAnchor } from "pst-api-contracts/extension-kernel";
import {
  checkLimits,
  emptyRecord,
  type JsonObject,
  recordBytes,
  references,
  type Store,
  storageLimits,
} from "pstdio-records";
import { historyItemId } from "../core-records/history/identity";
import { hostAnchorDetails, hostEndpoint, hostReference } from "../core-records/history/relations-host";
import { historyAddress, historyDescriptor, historyTarget } from "../core-records/history/relations-state";
import type { HistoryLinkSource } from "../core-records/history/relations-types";
import { isLocalResource, isPrivateHostAnchor, validHostAnchor } from "../core-records/links-types";
import { requestHash } from "../records/identity";
import { coreItemReference } from "../records/references";
import { segment, spaceFile } from "../records/space-file";
import { stamp } from "./record-values";
import { openPreferenceStage } from "./relay-verification";

const projectRow = (db: Database, anchor: ResourceAnchor) => {
  const table = anchor.type === "workspace" ? "workspaces" : "sessions";
  return db.query<{ project_id: string }, [string]>(`SELECT project_id FROM ${table} WHERE id=?`).get(anchor.id);
};

export const deviceLinkTable = (db: Database, projectId: string, deviceId: string) => {
  db.run("DROP TABLE IF EXISTS temp.import_device_links");
  db.run(
    "CREATE TEMP TABLE import_device_links(id TEXT,key TEXT,source TEXT,detail TEXT,PRIMARY KEY(id,key)) WITHOUT ROWID",
  );
  const insert = db.query("INSERT INTO temp.import_device_links VALUES (?,?,?,?)");
  let count = 0;
  const previous = db.query<{ detail: string }, [string, string]>(
    "SELECT detail FROM temp.import_device_links WHERE id=? AND key=?",
  );
  const addHost = (from: ResourceAnchor, to: ResourceAnchor, details: unknown) => {
    const reverse = isPrivateHostAnchor(from);
    const host = reverse ? from : to;
    const local = reverse ? to : from;
    if (
      !validHostAnchor(host, projectId) ||
      !isLocalResource(local) ||
      from.device ||
      to.device ||
      !to.role ||
      projectRow(db, local)?.project_id !== projectId
    )
      throw new Error("Unresolved legacy project link");
    const id = historyAddress({ kind: local.type, deviceId, entityId: local.id, projectId });
    const reference = hostReference(host);
    const key = `${to.role}:${reference.target}`;
    const direction = reverse ? "fromTarget" : "fromItem";
    const prior = previous.get(id, key);
    const old = prior && JSON.parse(prior.detail);
    if (old?.[direction]) throw new Error("Duplicate legacy project link");
    const value = {
      ...old,
      ...reference.details,
      ...(reverse ? { target: old?.target ?? hostEndpoint(projectId, host) } : hostAnchorDetails(projectId, host)),
      [direction]: true,
      legacy: { ...old?.legacy, [direction]: details },
    };
    if (!historyTarget(projectId, key, value)) throw new Error("Invalid project link reference");
    if (prior)
      db.run("UPDATE temp.import_device_links SET detail=? WHERE id=? AND key=?", [JSON.stringify(value), id, key]);
    else {
      insert.run(
        id,
        key,
        JSON.stringify({ kind: local.type, deviceId, entityId: local.id, projectId }),
        JSON.stringify(value),
      );
      count++;
    }
  };
  const add = (from: ResourceAnchor, to: ResourceAnchor, details: unknown) => {
    if (isPrivateHostAnchor(from) || isPrivateHostAnchor(to)) return addHost(from, to, details);
    if (
      (from.type !== "session" && from.type !== "workspace") ||
      (to.type !== "session" && to.type !== "workspace") ||
      from.device ||
      to.device ||
      !to.role ||
      projectRow(db, from)?.project_id !== projectId ||
      projectRow(db, to)?.project_id !== projectId
    )
      throw new Error("Unresolved legacy device link");
    const source: HistoryLinkSource = { kind: from.type, deviceId, entityId: from.id, projectId };
    const reference = coreItemReference("core", `history-${to.type}`, historyItemId(to.type, deviceId, to.id));
    const key = `${to.role}:${reference.target}`;
    const value = { ...reference.details, target: to, targetDeviceId: deviceId, fromItem: true, legacy: details };
    if (!historyTarget(projectId, key, value)) throw new Error("Invalid device link reference");
    insert.run(historyAddress(source), key, JSON.stringify(source), JSON.stringify(value));
    count++;
  };
  function* records() {
    const groups = db.query<{ id: string; source: string }, []>(
      "SELECT id,source FROM temp.import_device_links GROUP BY id,source ORDER BY id",
    );
    const find = db.query<{ key: string; detail: string }, [string]>(
      "SELECT key,detail FROM temp.import_device_links WHERE id=? ORDER BY key",
    );
    for (const { id, source } of groups.iterate()) {
      const descriptor = historyDescriptor(JSON.parse(source));
      const record = emptyRecord(id, `core/history-${descriptor.kind}`);
      const links: JsonObject = {};
      for (const { key, detail } of find.iterate(id)) links[key] = JSON.parse(detail);
      record.val = { localSource: descriptor, links };
      yield stamp(record);
    }
  }
  return { add, records, count: () => count };
};

type Table = ReturnType<typeof deviceLinkTable>;
export const verifyHistoryLinks = (store: Store, id: string, value: JsonObject) => {
  const keys = new Set(references(id, value, { refs: "/links" }).map((ref) => `${ref.role}:${ref.dst}`));
  let after: [string, string, string] | undefined;
  do {
    const page = store.referencePage({ id, dir: "out", limit: 200, after });
    for (const ref of page.rows)
      if (!keys.delete(`${ref.role}:${ref.dst}`)) throw new Error("Unexpected history reference");
    after = page.next ?? undefined;
  } while (after);
  if (keys.size) throw new Error("Missing staged history reference");
};

// The existing reconciliation service hands this device-local source to its
// persisted claimant (or first sign-in) only after the private commit succeeds.
export const stageDeviceLinks = (home: string, projectId: string, signature: string, table?: Table) => {
  const file = spaceFile({ type: "local-unclaimed" });
  if (!table?.count() && !existsSync(join(home, "records", segment(projectId), file))) return;
  const store = openPreferenceStage(home, projectId, file);
  try {
    const identity = requestHash([projectId, file]);
    const { legacy, saveN, appliedSeq, joined } = store.meta();
    const rows = Number(legacy?.rows ?? 0);
    if (
      joined ||
      saveN ||
      appliedSeq ||
      store.pending().length ||
      store.stagedAssetKeys().length ||
      store.storedCount() !== rows ||
      (legacy && (legacy.unit !== "device-links" || legacy.identity !== identity || legacy.state))
    )
      throw new Error("Invalid staged device links");
    const prefix = legacy?.signature === signature ? rows : 0;
    if (legacy?.signature !== signature)
      store.reset({ meta: { legacy: { unit: "device-links", identity, signature, rows: 0 } } });
    let pageBytes = 0;
    let copied = 0;
    let count = 0;
    let puts: ReturnType<typeof emptyRecord>[] = [];
    const flush = () => {
      if (!puts.length) return;
      const total = copied + puts.length;
      if (copied >= prefix) {
        checkLimits(puts);
        store.commit({ puts, meta: { legacy: { ...store.meta().legacy, rows: total } } });
      } else if (total > prefix) throw new Error("Incomplete device links checkpoint");
      for (const item of puts) {
        if (!isDeepStrictEqual(store.get(item.id), item)) throw new Error("Device link verification failed");
        const links = item.val.links as JsonObject;
        verifyHistoryLinks(store, item.id, item.val);
        count += Object.keys(links).length;
      }
      copied = total;
      pageBytes = 0;
      puts = [];
    };
    for (const item of table?.records() ?? []) {
      const size = recordBytes(item.val);
      if (pageBytes + size > storageLimits.commitBytes) flush();
      pageBytes += size;
      puts.push(item);
      if (puts.length === 1000) flush();
    }
    flush();
    if (copied < prefix || copied !== store.storedCount() || count !== (table?.count() ?? 0))
      throw new Error("Device link count mismatch");
    store.checkpoint();
  } finally {
    store.close();
  }
};
