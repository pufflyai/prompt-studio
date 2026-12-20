import type { Transaction } from "@electric-sql/pglite";
import type { resource_links } from "./schemas/resource-links";
import { seenPrefix } from "./sqlite-upgrade-seen";

type Address = { owner_id: number; record_id: string; deleted: boolean };
export async function* legacyAddresses(tx: Transaction, projectId: string) {
  await tx.query(
    `DECLARE legacy_addresses NO SCROLL CURSOR FOR
    SELECT r.owner_id,r.record_id,r.deleted FROM records r JOIN owners o ON o.id=r.owner_id
    WHERE o.project_id=$1 AND o.extension_id NOT IN ('pstdio','pstdio.automation-runs') AND NOT starts_with(o.extension_id,$2)
    ORDER BY r.owner_id,r.record_id`,
    [projectId, seenPrefix],
  );
  for (;;) {
    const { rows } = await tx.query<Address>("FETCH FORWARD 1000 FROM legacy_addresses");
    if (rows.length) yield rows;
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_addresses");
}

export async function* legacyLinks(tx: Transaction, projectId: string) {
  await tx.query(
    `DECLARE legacy_links NO SCROLL CURSOR FOR
    SELECT l.* FROM resource_links l JOIN owners o ON o.id=l.source_owner
    WHERE o.project_id=$1
    ORDER BY source_owner,source_kind,source_id,target_owner,target_kind,target_id`,
    [projectId],
  );
  for (;;) {
    const { rows } = await tx.query<typeof resource_links.$inferSelect>("FETCH FORWARD 1000 FROM legacy_links");
    if (rows.length) yield rows;
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_links");
}
