import { and, count, eq, gte, lt, sql } from "drizzle-orm";
import { meta } from "../db/schemas.sqlite";
import type { CoreClient } from "./client";
import type { HistoryChange } from "./history-changes";

export interface HistorySourceOwner {
  managerOrigin: string;
  accountId: string;
}
const claimPrefix = "history:owner:";
const claimKey = (kind: HistoryChange["kind"], id: string) => `${claimPrefix}${JSON.stringify([kind, id])}`;
const identity = (owner: HistorySourceOwner) => {
  if (
    !owner ||
    typeof owner.managerOrigin !== "string" ||
    !owner.managerOrigin ||
    typeof owner.accountId !== "string" ||
    !owner.accountId
  )
    throw new Error("History capture needs an authenticated source owner");
  return JSON.stringify([owner.managerOrigin, owner.accountId]);
};

const sourceClaim = (db: CoreClient, kind: HistoryChange["kind"], id: string) => {
  const claim = db
    .select({ value: meta.value })
    .from(meta)
    .where(eq(meta.key, claimKey(kind, id)))
    .get()?.value;
  if (claim === undefined) return undefined;
  if (
    !claim ||
    typeof claim !== "object" ||
    !("identity" in claim) ||
    typeof claim.identity !== "string" ||
    !("projectId" in claim) ||
    typeof claim.projectId !== "string"
  )
    throw new Error("Invalid history source owner metadata");
  return { identity: claim.identity, projectId: claim.projectId };
};

/** Local history edits resolve their persisted claim, independently of the current sign-in. */
export const historySourceOwner = (db: CoreClient, kind: HistoryChange["kind"], id: string) => {
  const claim = sourceClaim(db, kind, id);
  if (!claim) return null;
  const value: unknown = JSON.parse(claim.identity);
  if (!Array.isArray(value) || value.length !== 2 || value.some((part) => typeof part !== "string" || !part))
    throw new Error("Invalid history source owner identity");
  return { projectId: claim.projectId, owner: { managerOrigin: value[0] as string, accountId: value[1] as string } };
};

export const isHistorySourceOwner = (
  db: CoreClient,
  kind: HistoryChange["kind"],
  id: string,
  owner: HistorySourceOwner,
) => sourceClaim(db, kind, id)?.identity === identity(owner);

// A source ID has one durable account claim even after publication/deletion. Only its project teardown
// removes the claim, so a failed publication or a new login cannot adopt another account's history.
export const claimHistorySource = (
  db: CoreClient,
  change: Pick<HistoryChange, "kind" | "id" | "projectId">,
  owner: HistorySourceOwner,
) => {
  const claimed = identity(owner);
  if (!change.projectId) return false;
  db.insert(meta)
    .values({ key: claimKey(change.kind, change.id), value: { identity: claimed, projectId: change.projectId } })
    .onConflictDoNothing()
    .run();
  const saved = sourceClaim(db, change.kind, change.id);
  return saved?.identity === claimed && saved.projectId === change.projectId;
};

export const historySourceCount = (db: CoreClient) =>
  db
    .select({ n: count() })
    .from(meta)
    .where(and(gte(meta.key, claimPrefix), lt(meta.key, "history:owner;")))
    .get()!.n;

export const dropProjectHistoryOwners = (db: CoreClient, projectId: string) =>
  db
    .delete(meta)
    .where(
      and(
        gte(meta.key, claimPrefix),
        lt(meta.key, "history:owner;"),
        eq(sql<string>`json_extract(${meta.value}, '$.projectId')`, projectId),
      ),
    )
    .run();
