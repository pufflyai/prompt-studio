import type { AssetReference } from "pstdio-api-contracts";
import type { StorageOwner } from "pstdio-sync";
import type { DbClient } from "../../db/connection.pglite";
import type { watchAssetCollectionRevision } from "./asset-collection-revision";

const proofLifetimeMs = 5 * 60_000;
const maxProofs = 128;
const proofByDatabase = new WeakMap<DbClient, Map<string, AssetProof>>();
const ownerKey = (owner: StorageOwner) => JSON.stringify([owner.workbenchId, owner.extensionId]);

export interface AssetProof {
  watch: ReturnType<typeof watchAssetCollectionRevision>;
  revision: number;
  ownerId: number;
  after: string;
  limit: number;
  cutoff: string;
  candidates: Set<string>;
  examined: number;
  retiredTransfers: { operation_id: string; expected: AssetReference }[];
  nextVersion?: string;
  recordsAfter: string;
  pendingAfter: string;
  transfersAfter: string;
  sessionsAfter?: { createdAt: string; id: string };
  recoveryPoints?: { hours: number; sha256: string; bytes: number }[];
  recovery?: { settled: boolean; error?: unknown };
  recoveryBlocked?: boolean;
  stage: "records" | "pending" | "transfers" | "sessions" | "recovery";
  touchedAt: number;
  expiration?: ReturnType<typeof setTimeout>;
  advancing?: boolean;
  closed?: boolean;
}

const proofsFor = (db: DbClient) => {
  let proofs = proofByDatabase.get(db);
  if (!proofs) {
    proofs = new Map();
    proofByDatabase.set(db, proofs);
  }
  return proofs;
};

const forget = (proofs: Map<string, AssetProof>, key: string, proof: AssetProof) => {
  if (proofs.get(key) !== proof) return;
  clearTimeout(proof.expiration);
  proof.closed = true;
  proof.watch.close();
  proofs.delete(key);
};

const renew = (proofs: Map<string, AssetProof>, key: string, proof: AssetProof) => {
  clearTimeout(proof.expiration);
  proof.touchedAt = Date.now();
  proof.expiration = setTimeout(() => forget(proofs, key, proof), proofLifetimeMs);
  proof.expiration.unref();
};

export const dropAssetProof = (db: DbClient, owner: StorageOwner, proof: AssetProof) =>
  forget(proofsFor(db), ownerKey(owner), proof);

export const findAssetProof = (db: DbClient, owner: StorageOwner, after: string, limit: number) => {
  const proofs = proofsFor(db);
  const now = Date.now();
  for (const [key, proof] of proofs) {
    if (now - proof.touchedAt >= proofLifetimeMs) forget(proofs, key, proof);
  }
  const key = ownerKey(owner);
  const proof = proofs.get(key);
  if (!proof) return;
  if (proof.after !== after || proof.limit !== limit || proof.watch.current() !== proof.revision) {
    forget(proofs, key, proof);
    return;
  }
  renew(proofs, key, proof);
  return proof;
};

export const storeAssetProof = (db: DbClient, owner: StorageOwner, proof: AssetProof) => {
  const proofs = proofsFor(db);
  if (proofs.size >= maxProofs) {
    const oldest = proofs.entries().next().value;
    if (oldest) forget(proofs, ...oldest);
  }
  const key = ownerKey(owner);
  const previous = proofs.get(key);
  if (previous) forget(proofs, key, previous);
  proofs.set(key, proof);
  renew(proofs, key, proof);
};
