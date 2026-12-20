import type { Transaction } from "@electric-sql/pglite";
import type { AssetReference } from "pstdio-api-contracts";

interface Transfer {
  ownerId: number;
  operation: string;
  expected: AssetReference;
  at: number;
  cancelled: number | null;
}
export async function* legacyTransfers(tx: Transaction, projectId: string) {
  await tx.query(
    `DECLARE legacy_transfers NO SCROLL CURSOR FOR
    SELECT t.owner_id AS "ownerId",t.operation_id AS operation,t.expected,
      floor(extract(epoch from t.created_at)*1000)::float8 AS at,
      floor(extract(epoch from t.cancelled_at)*1000)::float8 AS cancelled
    FROM asset_transfers t JOIN owners o ON o.id=t.owner_id
    WHERE o.project_id=$1 ORDER BY t.owner_id,t.operation_id`,
    [projectId],
  );
  for (;;) {
    const { rows } = await tx.query<Transfer>("FETCH FORWARD 1000 FROM legacy_transfers");
    if (rows.length) yield rows;
    if (rows.length < 1000) break;
  }
  await tx.exec("CLOSE legacy_transfers");
}
