import { isDeepStrictEqual } from "node:util";
import type { Transaction } from "@electric-sql/pglite";
import { orderedBody } from "pstdio-sync/records";
import {
  numberAlias,
  numberHistory,
  orderedNumber,
  shownNumberAliases,
} from "../services/extension-storage/ordered-number-values";
import { isNumberRecord, numberValue } from "../services/extension-storage/resource-number-records";
import type { LegacyRecordRow } from "./sqlite-upgrade-records";

type Claim = {
  resource_id: string;
  extension_id: string;
  kind: string;
  shorthand: string;
  prefix: string;
  value: string;
  current: boolean;
  alias: boolean;
  canonical: boolean;
  canonical_current: boolean;
};

export const legacyNumberProjects = async (tx: Transaction) => {
  const { rows } = await tx.query<{ projectId: string }>(`SELECT project_id AS "projectId" FROM resource_numbers
 UNION SELECT project_id FROM resource_prefixes ORDER BY 1`);
  return rows;
};
export const legacyPrefixes = async (tx: Transaction, projectId: string) => {
  const { rows } = await tx.query<{
    extensionId: string | null;
    resourceKind: string | null;
    prefix: string;
    next: string;
    firstPending: string | null;
    confirmed: string | null;
  }>(
    `
   WITH floors AS (SELECT prefix,max(value) AS high,
      min(value) FILTER (WHERE NOT canonical AND current) AS "firstPending",
      max(value) FILTER (WHERE canonical) AS confirmed FROM resource_numbers WHERE project_id=$1 GROUP BY prefix),
   registered AS (SELECT * FROM resource_prefixes WHERE project_id=$1)
   SELECT prefix,extension_id AS "extensionId",kind AS "resourceKind",
      greatest(next_value, high+1) AS next, "firstPending", confirmed
   FROM registered FULL JOIN floors USING(prefix) ORDER BY prefix`,
    [projectId],
  );
  const invalid = await tx.query(
    `SELECT 1 FROM resource_numbers n WHERE n.project_id=$1 AND NOT EXISTS
    (SELECT 1 FROM records r JOIN owners o ON o.id=r.owner_id
     WHERE o.project_id=$1 AND o.extension_id='pstdio' AND r.record_id=n.resource_id) LIMIT 1`,
    [projectId],
  );
  if (invalid.rows.length) throw new Error("Unowned legacy number claim");
  const conflicting = await tx.query(
    `SELECT n.shorthand FROM resource_numbers n
    LEFT JOIN resource_prefixes p ON p.project_id=n.project_id AND p.prefix=n.prefix
    WHERE n.project_id=$1 AND n.current GROUP BY n.shorthand
    HAVING count(*)>1 OR bool_or(n.extension_id IS DISTINCT FROM p.extension_id OR n.kind IS DISTINCT FROM p.kind) LIMIT 1`,
    [projectId],
  );
  if (conflicting.rows.length) throw new Error("Conflicting legacy number claim");
  return rows;
};

const unpublished = (row: LegacyRecordRow, claims: Claim[]) => {
  const record = { ...row, revision: "", exists: true, asset: null, shared: null };
  if (row.asset || !isNumberRecord(record)) throw new Error("Missing canonical resource number");
  const number = numberValue(record);
  const [claim] = claims;
  if (
    claims.length !== 1 ||
    !claim ||
    claim.canonical ||
    claim.canonical_current ||
    !claim.current ||
    claim.extension_id !== number.extensionId ||
    claim.kind !== number.kind ||
    claim.prefix !== number.prefix ||
    Number(claim.value) !== number.value ||
    claim.shorthand !== `${number.prefix}-${number.value}` ||
    number.aliases.length
  )
    throw new Error("Unsupported pending number history");
  return number;
};

const verifiedNumber = (row: LegacyRecordRow, claims: Claim[]) => {
  const canonical = row.canonical;
  if (!canonical) return unpublished(row, claims);
  const value = orderedNumber(canonical, true);
  if (
    !value ||
    canonical.deleted !== row.deleted ||
    row.asset ||
    Object.keys(canonical.texts ?? {}).length ||
    (!row.deleted && !isDeepStrictEqual(orderedBody(canonical).value, row.value))
  )
    throw new Error("Unsupported legacy core record");
  const current = `${value.prefix}-${value.value}`;
  const expected = new Set([
    current,
    ...value.aliases,
    ...shownNumberAliases(canonical),
    ...Object.entries(numberHistory(canonical)).map(([prefix, high]) => `${prefix}-${high}`),
  ]);
  const aliases = [];
  for (const claim of claims) {
    const parts = numberAlias(claim.shorthand);
    const live = !row.deleted && claim.shorthand === current;
    if (
      !parts ||
      parts.prefix !== claim.prefix ||
      parts.value !== Number(claim.value) ||
      claim.current !== live ||
      claim.canonical_current !== live ||
      !claim.canonical ||
      (!live && !claim.alias) ||
      !expected.delete(claim.shorthand) ||
      claim.extension_id !== value.extensionId ||
      claim.kind !== value.kind
    )
      throw new Error("Legacy number index mismatch");
    if (claim.shorthand !== current) aliases.push(claim.shorthand);
  }
  if (expected.size) throw new Error("Missing legacy number claims");
  return { ...value, aliases };
};

export const legacyNumbers = async (tx: Transaction, projectId: string, records: LegacyRecordRow[]) => {
  const { rows } = await tx.query<Claim>(
    `SELECT * FROM resource_numbers WHERE project_id=$1
  AND resource_id=ANY($2::text[]) ORDER BY shorthand`,
    [projectId, records.map((r) => r.recordId)],
  );
  const claims = new Map<string, Claim[]>();
  for (const claim of rows) {
    const group = claims.get(claim.resource_id) ?? [];
    group.push(claim);
    claims.set(claim.resource_id, group);
  }
  return records.map((row) => verifiedNumber(row, claims.get(row.recordId) ?? []));
};
