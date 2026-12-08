import type { StorageOwner } from "pstdio-sync";
import type { DbClient } from "../../db/connection.pglite";

const holds = new WeakMap<DbClient, Map<string, symbol>>();
const ownerKey = (owner: StorageOwner) => JSON.stringify([owner.workbenchId, owner.extensionId]);
const ownerHolds = (db: DbClient) => {
  let owners = holds.get(db);
  if (!owners) {
    owners = new Map();
    holds.set(db, owners);
  }
  return owners;
};

/**
 * While a never-joined owner uploads its founding state, its saves stay pending instead of settling into
 * canonical state. Canonical records then still equal the uploaded state when the relay accepts it, and
 * the saves made meanwhile upload after it in their original order. The hold lives only in this runtime:
 * after a restart, held saves settle locally again before the next founding attempt reads them.
 */
export const holdLocalSettlement = (db: DbClient, owner: StorageOwner) => {
  const token = Symbol("founding");
  ownerHolds(db).set(ownerKey(owner), token);
  return token;
};
/** Without a token, ends any hold: a new sync pass has no founding upload in flight. */
export const releaseLocalSettlement = (db: DbClient, owner: StorageOwner, token?: symbol) => {
  const owners = ownerHolds(db);
  if (!token || owners.get(ownerKey(owner)) === token) owners.delete(ownerKey(owner));
};
export const localSettlementHeld = (db: DbClient, owner: StorageOwner, token?: symbol) => {
  const held = ownerHolds(db).get(ownerKey(owner));
  return token ? held === token : held !== undefined;
};
