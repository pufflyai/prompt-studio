import { and, eq } from "drizzle-orm";
import type { StorageOwner } from "pstdio-sync";
import type { DbClient } from "../../db/connection.pglite";
import { recovery_point_owners } from "../../db/schemas.pg";
import type { AssetProof } from "./asset-collection-proof";
import { collectReferences } from "./asset-reference-scan";
import { decompressRecoveryBytes, RecoveryScanLimit, recoveryFilesFor } from "./recovery-files";

const deferredRecoveryBytes = 512 * 1_024;
const maxProofBytes = 8 * 1_024 * 1_024;
let pendingRecovery = Promise.resolve();

export const recoveryPoints = (db: Pick<DbClient, "select">, owner: StorageOwner, ownerId: number) => {
  const points = recovery_point_owners;
  return db
    .select({ hours: points.hours, sha256: points.sha256, bytes: points.bytes })
    .from(points)
    .where(and(eq(points.project_id, owner.workbenchId), eq(points.owner_id, ownerId)))
    .orderBy(points.hours)
    .limit(4);
};

const retainRecovery = async (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  try {
    if ((proof.recoveryPoints?.length ?? 0) > 3) throw new RecoveryScanLimit();
    for (const point of proof.recoveryPoints ?? []) {
      if (!proof.candidates.size || proof.closed) break;
      const files = await recoveryFilesFor(db).read(owner.workbenchId, point.hours, point, maxProofBytes);
      const records: unknown = JSON.parse((await decompressRecoveryBytes(files.records, maxProofBytes)).toString());
      if (!Array.isArray(records)) throw new Error("The owner's recovery records are unreadable.");
      collectReferences(records, proof.candidates);
    }
  } catch (error) {
    if (!(error instanceof RecoveryScanLimit)) throw error;
    proof.recoveryBlocked = true;
  }
};

export const advanceRecoveryProof = async (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  proof.recoveryPoints ??= await recoveryPoints(db, owner, proof.ownerId);
  if (!proof.recovery && proof.recoveryPoints.some(({ bytes }) => bytes > deferredRecoveryBytes)) {
    const recovery: NonNullable<AssetProof["recovery"]> = { settled: false };
    proof.recovery = recovery;
    pendingRecovery = pendingRecovery
      .then(() => retainRecovery(db, owner, proof))
      .then(
        () => {
          recovery.settled = true;
        },
        (error: unknown) => {
          recovery.error = error;
          recovery.settled = true;
        },
      );
  }
  if (proof.recovery) {
    if (proof.recovery.error) throw proof.recovery.error;
    return proof.recovery.settled;
  }
  await retainRecovery(db, owner, proof);
  return true;
};
