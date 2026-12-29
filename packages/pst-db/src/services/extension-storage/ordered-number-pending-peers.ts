import { sql } from "drizzle-orm";
import type { StorageOwner } from "pst-sync";
import type { OrderedRecord } from "pst-sync/records";
import { jsonRows } from "../../db/json-rows";

import { jsonBatches } from "./json-batches";
import type { OrderedJournal } from "./ordered-journal";
import { orderedNumber } from "./ordered-number-values";
import type { OrderedTransaction } from "./ordered-sql";
import { storageOwnerKey } from "./storage-owner-key";

/** Number claims couple otherwise independent records. Include pending claimants before
 * checking a repair's author-group budget. Shown aliases retain original claims after
 * optimistic renumbering; settled alias history never loads author payloads. */
export const pendingOrderedNumberPeers = async (
  journal: OrderedJournal,
  tx: OrderedTransaction,
  owner: StorageOwner,
  ids: string[],
  views: Map<string, OrderedRecord>,
) => {
  const included = new Set(ids);
  const keys = [
    ...new Map(
      [...views.values()].flatMap((record) => {
        const number = orderedNumber(record);
        if (!number) return [];
        const key = {
          extension_id: number.extensionId,
          kind: number.kind,
          shorthand: `${number.prefix}-${number.value}`,
        };
        return [[JSON.stringify(key), key] as const];
      }),
    ).values(),
  ];
  const peers = new Set<string>();
  for (const batch of jsonBatches(keys)) {
    // Aliases are found by shorthand first, so the work stays bounded by the requested keys. Joining
    // identities on kind alone first multiplies every requested key by every resource of that kind.
    const result = await tx.all(sql`WITH requested AS (
      SELECT DISTINCT extension_id, kind, shorthand FROM ${jsonRows(batch, "k", ["extension_id", "kind", "shorthand"])}
    ), alias_matches AS MATERIALIZED (
      SELECT a.resource_id, r.extension_id, r.kind FROM requested r
        CROSS JOIN resource_numbers a
          ON a.alias AND a.project_id = ${owner.workbenchId} AND a.shorthand = r.shorthand
    ) SELECT candidate.resource_id FROM (
      SELECT i.resource_id FROM requested
        CROSS JOIN resource_numbers i USING(extension_id, kind, shorthand)
        WHERE i.current AND i.project_id = ${owner.workbenchId}
      UNION ALL
      SELECT m.resource_id FROM alias_matches m
        CROSS JOIN resource_numbers i
          ON i.current AND i.project_id = ${owner.workbenchId} AND i.resource_id = m.resource_id
            AND i.extension_id = m.extension_id AND i.kind = m.kind
    ) candidate
    WHERE NOT EXISTS (SELECT 1 FROM ${sql`(SELECT value AS id FROM json_each(${JSON.stringify(ids)})) included`}
      WHERE included.id = candidate.resource_id)
      AND EXISTS (SELECT 1 FROM operations o
        WHERE o.owner_id = ${storageOwnerKey(owner)} AND o.envelope IS NOT NULL AND o.settled_epoch IS NULL
          AND ${sql`candidate.resource_id IN (SELECT value FROM json_each(o.touches))`})
    LIMIT 100`);
    for (const row of result as { resource_id: string }[])
      if (!included.has(row.resource_id)) peers.add(row.resource_id);
  }
  if (!peers.size) return [];
  const added = new Set<string>();
  // A bounded page is enough to make progress. The projection loop seeks any remaining
  // outside claimants after these complete atomic groups have entered its scope.
  for (const { operation } of await journal.pendingFor([...peers]))
    for (const edit of operation.edits) if (!included.has(edit.recordId)) added.add(edit.recordId);
  return [...added];
};
