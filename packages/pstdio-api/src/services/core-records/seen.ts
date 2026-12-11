import { createHash } from "node:crypto";
import type { ChangeHead } from "pstdio-api-contracts";
import { resourceKey } from "pstdio-api-contracts/extension-kernel";
import { joinPath } from "pstdio-records";
import type { AppRecordsInput, RecordsService } from "../records/types";
import { historyOwnerKey } from "./history/identity";

export const seenPrincipal = (login?: { managerOrigin: string; accountId: string } | null) =>
  JSON.stringify(["pstdio", "resource-seen", login?.managerOrigin ?? null, login?.accountId ?? null]);
export const seenRecordId = (head: ChangeHead, provider: string) =>
  createHash("sha256")
    .update(JSON.stringify([resourceKey(head.resource), provider, head.stamp.lineage]))
    .digest("hex");
export const highestSeen = (value: unknown) => {
  let result: bigint | undefined;
  for (const revision of Object.values(value ?? {})) {
    if (typeof revision !== "string" || !/^(0|[1-9][0-9]{0,39})$/.test(revision)) continue;
    const n = BigInt(revision);
    if (result === undefined || n > result) result = n;
  }
  return result;
};
const principalOwner = (principal: string) => {
  const value = JSON.parse(principal) as unknown;
  if (!Array.isArray(value) || value.length !== 4 || value[0] !== "pstdio" || value[1] !== "resource-seen")
    throw new Error("Invalid seen principal");
  if (value[2] === null && value[3] === null) return undefined;
  if (typeof value[2] !== "string" || !value[2] || typeof value[3] !== "string" || !value[3])
    throw new Error("Invalid seen principal");
  return { managerOrigin: value[2], accountId: value[3] };
};
type SeenHead = ChangeHead & { provider: string };
export const createCoreSeen = (
  input: Pick<AppRecordsInput, "privateOwner" | "local" | "deviceId"> & {
    records: RecordsService;
    serial<T>(projectId: string, principal: string, run: () => Promise<T>): Promise<T>;
  },
) => ({
  async open(options: { projectId: string; principal: string }) {
    const identity = principalOwner(options.principal);
    const lease = await input.privateOwner?.();
    const check = async () => {
      // forOwner performs synchronous project/service admission without opening another file.
      input.records.forOwner({ projectId: options.projectId, ownerId: "core" });
      lease?.signal.throwIfAborted();
      const current = await input.privateOwner?.();
      if (identity) {
        if (
          !lease ||
          !current ||
          current.signal !== lease.signal ||
          historyOwnerKey(lease.owner) !== historyOwnerKey(identity) ||
          historyOwnerKey(current.owner) !== historyOwnerKey(identity)
        )
          throw new Error("Reader changed");
      } else if (current) throw new Error("Reader changed");
      lease?.signal.throwIfAborted();
    };
    await check();
    const records =
      identity &&
      input.records.forOwner({
        projectId: options.projectId,
        ownerId: "core",
        space: { type: "private", userId: historyOwnerKey(identity) },
        signal: lease!.signal,
      });
    const key = (id: string) => ({
      scope: "project" as const,
      scope_id: options.projectId,
      extension_id: "pstdio",
      key: `anonymous-resource-seen:${id}`,
      project_id: options.projectId,
    });
    const idOf = (head: ChangeHead, provider: string) => {
      if (head.resource.projectId !== options.projectId) throw new Error("Seen resource belongs to another project");
      return seenRecordId(head, provider);
    };
    const values = async (heads: SeenHead[]) => {
      if (!Array.isArray(heads) || heads.length > 100) throw new Error("Read at most100 seen baselines");
      await check();
      const ids = heads.map((head) => idOf(head, head.provider));
      if (!records) return ids.map((id) => input.local.preferences.get(key(id))?.value);
      return (await records.getMany(ids.map((id) => `seen:${id}`))).map((row) => row?.value.revisions);
    };
    return {
      principal: options.principal,
      async query(heads: SeenHead[]) {
        const previous = await values(heads);
        await check();
        return heads.map(({ resource, stamp }, index) => ({
          resource,
          stamp,
          changedSinceSeen:
            highestSeen(previous[index]) !== undefined && BigInt(stamp.revision) > highestSeen(previous[index])!,
        }));
      },
      acknowledge(head: ChangeHead, provider: string) {
        return input.serial(options.projectId, options.principal, async () => {
          const id = idOf(head, provider);
          if (!/^(0|[1-9][0-9]{0,39})$/.test(head.stamp.revision)) throw new Error("Invalid seen revision");
          const [current] = await values([{ ...head, provider }]);
          const previous = highestSeen(current);
          if (previous !== undefined && previous >= BigInt(head.stamp.revision)) return;
          await check();
          if (!records) {
            // No await separates the final read/write: anonymous state never enters a private Records file.
            const latest = input.local.preferences.get(key(id))?.value as Record<string, string> | undefined;
            const maximum = highestSeen(latest);
            if (maximum === undefined || maximum < BigInt(head.stamp.revision))
              input.local.preferences.set(key(id), { ...latest, [input.deviceId]: head.stamp.revision });
            return;
          }
          await records.commit({
            operationId: crypto.randomUUID(),
            edits: [
              {
                id: `seen:${id}`,
                kind: "seen",
                set: {
                  "/principal": options.principal,
                  "/provider": provider,
                  "/resource": resourceKey(head.resource),
                  "/lineage": head.stamp.lineage,
                  [joinPath("revisions", input.deviceId)]: head.stamp.revision,
                },
              },
            ],
          });
        });
      },
    };
  },
});
