import type { Database } from "bun:sqlite";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { LegacyRecordSource } from "pstdio-db";
import { checkLimits, emptyRecord, type RecordState, type Save } from "pstdio-records";
import { numberId, parseNumber, parsePrefix, prefixId } from "../core-records/resource-numbers/model";
import { storedLinks } from "../core-records/resource-numbers/ordered-policy";
import { kindName, localId, recordId, requestHash } from "../records/identity";
import { coreItemReference } from "../records/references";
import { pendingNumberRecord } from "./pending-numbers";
import { parseAddress, type RecordOwner, stamp } from "./record-values";

export const prefixRecords = async (source: LegacyRecordSource, projectId: string) => {
  const seen = new Set<string>();
  return (await source.prefixes(projectId)).map((row) => {
    if (!row.extensionId || !row.resourceKind) throw new Error("Unresolved legacy prefix owner");
    const extensionId = canonicalExtensionId(row.extensionId);
    const name = kindName(extensionId, row.resourceKind);
    if (seen.has(name)) throw new Error("Conflicting legacy resource prefixes");
    seen.add(name);
    const record = emptyRecord(recordId("core", prefixId(row.prefix)), "core/resource-prefix");
    const { prefix, resourceKind, firstPending, confirmed } = row;
    record.val = parsePrefix({ prefix, resourceKind, extensionId, next: Number(row.next) });
    if (firstPending !== null) {
      const next = Number(firstPending);
      if (!Number.isSafeInteger(next) || next <= Number(confirmed))
        throw new Error("Inconsistent pending allocation range");
      if (confirmed !== null || next > 1) {
        record.canon = { ...record.val, next };
        stamp(record);
      } else record.canon = {};
      checkLimits([record]);
      return record;
    }
    checkLimits([record]);
    return stamp(record);
  });
};

type NumberRow = Awaited<ReturnType<LegacyRecordSource["numbers"]>>[number];
type Target = { id: string; kind: string; deleted: number };
const resourceKey = (owner: RecordOwner, id: string) => {
  const [scope, project, type, name, key] = parseAddress(id);
  if (scope !== "project" || project !== owner.projectId) {
    const prefix = owner.mappings.find(({ upgrade }) => upgrade.prefix !== undefined && id.startsWith(upgrade.prefix))
      ?.upgrade.prefix;
    return prefix === undefined ? id : id.slice(prefix.length);
  }
  if (type === "collection") return key;
  if (type !== "kv" || !name) return;
  const prefix = owner.mappings.find(({ upgrade }) => upgrade.prefix !== undefined && name.startsWith(upgrade.prefix))
    ?.upgrade.prefix;
  return prefix === undefined ? name : name.slice(prefix.length);
};

// The released allocator assigned the resource ID before the extension chose its
// record address. Index those addresses during the copy, including on resume.
export const numberTargets = (db: Database) => {
  db.run("DROP TABLE IF EXISTS temp.number_targets");
  db.run(
    "CREATE TEMP TABLE number_targets(owner TEXT,resource TEXT,id TEXT,kind TEXT,deleted INTEGER,PRIMARY KEY(owner,resource,id)) WITHOUT ROWID",
  );
  const insert = db.query("INSERT INTO temp.number_targets VALUES(?,?,?,?,?)");
  const lookup = db.query<Target, [string, string]>(
    "SELECT id,kind,deleted FROM temp.number_targets WHERE owner=? AND resource=? ORDER BY deleted LIMIT 2",
  );
  return {
    index(owner: RecordOwner, row: Pick<RecordState, "id" | "kind" | "vdeleted">) {
      const extension = canonicalExtensionId(owner.extensionId);
      const id = localId(extension, row.id);
      const key = resourceKey(owner, id);
      if (key) insert.run(extension, key, id, row.kind.slice(extension.length + 1), Number(row.vdeleted));
    },
    resolve(number: Pick<NumberRow, "extensionId" | "id">) {
      const [one, two] = lookup.all(number.extensionId, number.id);
      if (one && two && one.deleted === two.deleted) throw new Error("Ambiguous legacy resource address");
      return one;
    },
  };
};

const numberRecord = (number: NumberRow, target: Target | undefined, removed: boolean) => {
  const { extensionId, kind: resourceKind, id: resourceId, prefix, value, aliases } = number;
  const key = numberId(extensionId, resourceKind, resourceId);
  const record = emptyRecord(recordId("core", key), "core/resource-number");
  const item = target && coreItemReference(extensionId, target.kind, target.id);
  const data = parseNumber({
    extensionId,
    resourceKind,
    resourceId,
    recordKind: target?.kind ?? resourceKind,
    legacyRecordId: target?.id ?? null,
    prefix,
    value,
    aliases,
    removed,
    ordinal: 0,
    operationKey: requestHash(["legacy", key]),
    requestFingerprint: requestHash(number),
    links: item ? { [`resource:${item.target}`]: item.details } : {},
  });
  data.links = storedLinks(data);
  record.val = data;
  checkLimits([record]);
  return stamp(record);
};

export async function* numberPages(
  source: LegacyRecordSource,
  projectId: string,
  targets: ReturnType<typeof numberTargets>,
  queue: Map<string, Save[]>,
) {
  for await (const rows of source.pages(projectId, "numbers")) {
    const values = await source.numbers(projectId, rows);
    yield rows.map((row, index) => {
      const value = values[index]!;
      const record = numberRecord(value, targets.resolve(value), row.deleted);
      return {
        record: row.canonical ? record : pendingNumberRecord(queue, row.recordId, row.value, record),
        deleted: row.deleted,
      };
    });
  }
}
