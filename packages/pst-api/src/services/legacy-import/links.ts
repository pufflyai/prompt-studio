import type { Database } from "bun:sqlite";
import { resourceAnchorSchema } from "pst-api-contracts";
import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { LegacyRecordSource } from "pst-db";
import type { JsonObject, Store } from "pstdio-records";
import { linkedAddress } from "../core-records/links-state";
import { recordId } from "../records/identity";
import { deviceLinkTable } from "./device-links";
import type { numberTargets } from "./numbers";
import { address, type RecordOwner } from "./record-values";

type Edge = ReturnType<LegacyRecordSource["links"]> extends AsyncGenerator<(infer Row)[]> ? Row : never;
type Targets = ReturnType<typeof numberTargets>;
type Endpoint = { extensionId: string; id: string; type: string };
const endpoint = (owners: Map<number, RecordOwner>, ownerId: number, type: string, id: string) => {
  const owner = owners.get(ownerId);
  if (!owner || !type || !id) throw new Error("Unresolved legacy link endpoint");
  return { extensionId: canonicalExtensionId(owner.extensionId), type, id };
};
const itemId = (targets: Targets, resource: Endpoint) => {
  const row = targets.resolve({ extensionId: resource.extensionId, id: resource.id, kind: resource.type });
  if (!row || row.deleted) throw new Error("Missing legacy link item");
  return recordId(resource.extensionId, row.id);
};

const convert = (
  owners: Map<number, RecordOwner>,
  targets: Targets,
  projectId: string,
  edge: Edge,
  deviceLinks: ReturnType<typeof deviceLinkTable>,
) => {
  const source = endpoint(owners, edge.source_owner, edge.source_kind, edge.source_id);
  const target = endpoint(owners, edge.target_owner, edge.target_kind, edge.target_id);
  const { sourceRef, ...details } = edge.details;
  const from = resourceAnchorSchema.parse({ ...sourceRef, ...source, projectId });
  const to = resourceAnchorSchema.parse({ ...details, ...target, projectId, role: edge.role });
  if (source.extensionId === "pstdio" && target.extensionId === "pstdio") {
    deviceLinks.add(from, to, edge.details);
    return;
  }
  const reverse = source.extensionId === "pstdio";
  const item = reverse ? target : source;
  const other = reverse ? source : target;
  const id = itemId(targets, item);
  if (other.extensionId !== "pstdio") {
    return {
      id,
      key: `${edge.role}:${itemId(targets, other)}`,
      direction: "item",
      value: { ...edge.details, item: from, target: to },
    };
  }
  if (!["workspace", "session", "file"].includes(other.type)) throw new Error("Invalid legacy local target");
  const direction = reverse ? "fromTarget" : "fromItem";
  return {
    id,
    key: `${edge.role}:${other.type}:${other.id}`,
    direction,
    value: {
      localTarget: { type: other.type, id: other.id },
      item: reverse ? to : from,
      [direction]: true,
      legacy: { [direction]: edge.details },
    },
  };
};

const indexedLinks = (store: Store, id: string) => {
  const refs = new Set<string>();
  let after: [string, string, string] | undefined;
  do {
    const page = store.referencePage({ id, dir: "out", limit: 200, after });
    for (const ref of page.rows) refs.add(`${ref.role}:${ref.dst}`);
    after = page.next ?? undefined;
  } while (after);
  return refs;
};

// The target may be thousands of pages after the source. Keep just the addresses
// and edge payloads in temporary tables, scoped to this project and transaction.
export const stageLinks = async (
  db: Database,
  source: LegacyRecordSource,
  projectId: string,
  owners: Map<number, RecordOwner>,
  targets: Targets,
  deviceId: string,
) => {
  const deviceLinks = deviceLinkTable(db, projectId, deviceId);
  db.run("DROP TABLE IF EXISTS temp.import_links");
  db.run(
    "CREATE TEMP TABLE import_links(id TEXT,key TEXT,direction TEXT,detail TEXT,PRIMARY KEY(id,key,direction)) WITHOUT ROWID",
  );
  for await (const page of source.addresses(projectId)) {
    db.transaction(() => {
      for (const row of page) {
        const owner = owners.get(row.owner_id)!;
        targets.index(owner, { ...address(owner, row.record_id), vdeleted: row.deleted });
      }
    })();
  }
  const insert = db.query("INSERT INTO temp.import_links VALUES(?,?,?,?)");
  let count = 0;
  for await (const page of source.links(projectId)) {
    db.transaction(() => {
      for (const edge of page) {
        const link = convert(owners, targets, projectId, edge, deviceLinks);
        if (link) insert.run(link.id, link.key, link.direction, JSON.stringify(link.value));
        count++;
      }
    })();
  }
  if (count !== Array.from(owners.values()).reduce((sum, o) => sum + o.links, 0))
    throw new Error("Legacy link count mismatch");
  const find = db.query<{ key: string; detail: string }, [string]>(
    "SELECT key,detail FROM temp.import_links WHERE id=? ORDER BY key,direction",
  );
  return {
    deviceLinks,
    entries(id: string) {
      const entries: Record<string, JsonObject> = {};
      for (const row of find.iterate(id)) {
        const value = JSON.parse(row.detail);
        const first = entries[row.key];
        if (first) {
          const item = resourceAnchorSchema.parse(first.item);
          if (!first.fromItem || !value.fromTarget || item.type !== value.item.type || item.id !== value.item.id)
            throw new Error("Conflicting legacy link identities");
          value.fromItem = true;
          value.legacy = { ...(first.legacy as JsonObject), ...value.legacy };
        }
        entries[row.key] = value;
      }
      return Object.keys(entries).length ? entries : undefined;
    },
    verify(store: Store) {
      const edges = db.query<{ id: string; key: string; detail: string }, []>(
        "SELECT id,key,detail FROM temp.import_links ORDER BY id,key",
      );
      let prior: string | undefined;
      let refs = new Set<string>();
      for (const { id, key, detail } of edges.iterate()) {
        if (id !== prior) {
          prior = id;
          refs = indexedLinks(store, id);
        }
        if (!refs.has(key)) throw new Error("Missing staged reference");
        const { item, localTarget } = JSON.parse(detail);
        if (localTarget && linkedAddress(store, item) !== id) throw new Error("Unresolved legacy link address");
      }
    },
  };
};
