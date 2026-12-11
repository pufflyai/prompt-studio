import { createHash } from "node:crypto";
import type { HistorySourceOwner } from "pstdio-db/sqlite";
import { canonicalJson, type Json } from "pstdio-sync-contracts";

/** Exact legacy account namespace. Manager base paths remain distinct. */
export const historyOwnerKey = (owner: HistorySourceOwner) => {
  if (
    !owner ||
    typeof owner.managerOrigin !== "string" ||
    !owner.managerOrigin ||
    typeof owner.accountId !== "string" ||
    !owner.accountId
  )
    throw new Error("History requires an authenticated account");
  return JSON.stringify([owner.managerOrigin, owner.accountId]);
};

/** Fixed-size identities keep arbitrary entity names and file paths out of operation IDs. */
export const historyIdentity = (role: string, value: Json) =>
  `history-${role}-${createHash("sha256").update(canonicalJson(value)).digest("hex")}`;

export const historyItemId = (kind: string, deviceId: string, id: string) =>
  historyIdentity("item", [kind, deviceId, id]);
