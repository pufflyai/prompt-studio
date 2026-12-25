import { isDeepStrictEqual } from "node:util";
import { orderedBody } from "pst-sync/records";
import type { LegacyRecordOwner, LegacyRecordSource } from "./sqlite-upgrade-records";

export const seenPrefix = '["pstdio","resource-seen",';
export const seenIdentity = (owner: LegacyRecordOwner) => {
  if (!owner.extensionId.startsWith(seenPrefix)) return;
  const [, , managerOrigin, accountId] = JSON.parse(owner.extensionId);
  const anonymous = managerOrigin === null && accountId === null;
  if (
    (!anonymous &&
      (typeof managerOrigin !== "string" || !managerOrigin || typeof accountId !== "string" || !accountId)) ||
    owner.extensionId !== JSON.stringify(["pstdio", "resource-seen", managerOrigin, accountId]) ||
    owner.tombstones ||
    owner.skipped ||
    owner.assetTransfers ||
    owner.links ||
    owner.assets ||
    owner.textFields ||
    owner.nativeFields ||
    (anonymous && (owner.joined || owner.pending))
  )
    throw new Error("Unresolved legacy seen owner");
  return anonymous
    ? { owner, reader: null }
    : { owner, reader: { managerOrigin: String(managerOrigin), accountId: String(accountId) } };
};

export async function* anonymousSeenPages(records: LegacyRecordSource, startedAt: number) {
  for (const { owner, reader } of records.seenOwners) {
    if (reader) continue;
    let count = 0;
    for await (const page of records.pages(owner.projectId, { seen: owner.id })) {
      count += page.length;
      yield page.map((row) => {
        const body = row.canonical && !row.canonical.deleted ? orderedBody(row.canonical) : null;
        const value = row.value;
        if (
          !body ||
          row.deleted ||
          row.asset ||
          body.asset ||
          body.shared ||
          !isDeepStrictEqual(body.value, value) ||
          !/^[a-f0-9]{64}$/.test(row.recordId) ||
          !value ||
          typeof value !== "object" ||
          Array.isArray(value) ||
          !Object.keys(value).length ||
          Object.entries(value).some(
            ([device, n]) => !device || typeof n !== "string" || !/^(0|[1-9][0-9]{0,39})$/.test(n),
          )
        )
          throw new Error("Invalid anonymous seen baseline");
        return {
          scope: "project",
          scope_id: owner.projectId,
          project_id: owner.projectId,
          extension_id: "pstdio",
          key: `anonymous-resource-seen:${row.recordId}`,
          value: JSON.stringify(value),
          updated_at: new Date(startedAt).toISOString(),
        };
      });
    }
    if (count !== owner.live) throw new Error("Anonymous seen count mismatch");
  }
}
