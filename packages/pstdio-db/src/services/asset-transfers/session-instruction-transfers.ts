import { and, eq, notExists, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbClient } from "../../db/connection.pglite";
import { assetTransfers, owners } from "../../db/schemas.pg";

// A normal transfer can use the same immutable bytes as the generated instructions.
// Preserve its version when removing the deleted project's generated context.
export const listProjectInstructionTransfers = (
  db: DbClient,
  projectId: string,
  after?: { ownerId: number; operationId: string },
) => {
  const ordinary = alias(assetTransfers, "ordinary_asset_transfers");
  const digest = sql<string>`${assetTransfers.expected}->>'sha256'`;
  const shared = db
    .select({ id: ordinary.operation_id })
    .from(ordinary)
    .where(
      and(
        eq(ordinary.owner_id, assetTransfers.owner_id),
        sql`NOT (${ordinary.expected} ?| ARRAY['sessionInstruction', 'retainedSessionAsset'])`,
        eq(sql<string>`${ordinary.expected}->>'sha256'`, digest),
      ),
    );
  return db
    .select({
      ownerId: assetTransfers.owner_id,
      extensionId: owners.extension_id,
      operationId: assetTransfers.operation_id,
      digest,
      removeVersion: notExists(shared),
    })
    .from(owners)
    .innerJoin(assetTransfers, eq(assetTransfers.owner_id, owners.id))
    .where(
      and(
        eq(owners.project_id, projectId),
        sql`${assetTransfers.expected} ?| ARRAY['sessionInstruction', 'retainedSessionAsset']`,
        after
          ? sql`(${assetTransfers.owner_id}, ${assetTransfers.operation_id}) > (${after.ownerId}, ${after.operationId})`
          : undefined,
      ),
    )
    .orderBy(assetTransfers.owner_id, assetTransfers.operation_id)
    .limit(64);
};
