import { fingerprint } from "pstdio-sync-contracts";
import { movedValueStamps } from "./ordered-move-stamps";
import type { OrderedEdit, OrderedOperation, OrderedRecord } from "./ordered-operation";

export const parts = (recordId: string) => {
  try {
    const value = JSON.parse(recordId) as unknown;
    return Array.isArray(value) && value.every((part) => typeof part === "string") ? (value as string[]) : undefined;
  } catch {
    return undefined;
  }
};
export const forwardIdentity = (operationId: string, originalFingerprint: string) =>
  fingerprint({ forwardedOperationId: operationId, originalFingerprint });

type RequestIdentity = (id: string) => Promise<string | undefined>;

export const matchesForward = async (
  before: string | null | undefined,
  after: string,
  requestIdentity: RequestIdentity,
) => {
  const observed = parts(before ?? "");
  const actual = parts(after);
  if (!actual || observed?.[0] !== "pending" || !observed[2]) return false;
  const id = actual[actual[0] === "pending" ? 1 : 2];
  if (!id?.startsWith("forward:") || id.split(":")[2] !== observed[2]) return false;
  return (await requestIdentity(id)) === (await forwardIdentity(id, observed[2]));
};

export const conditionForward = async (
  edit: OrderedEdit,
  original: OrderedOperation["edits"][number],
  view: OrderedRecord,
  unwrap: boolean,
  collection: boolean,
  requestIdentity: RequestIdentity,
) => {
  // Companion guards keep every original observation except identities proven to be its own forward.
  const condition = original.condition;
  if (condition && (edit.expectedRevision || edit.observedLifetime)) {
    const lifetime = (await matchesForward(condition.lifetime, view.lifetime, requestIdentity))
      ? view.lifetime
      : condition.lifetime;
    if ("stamps" in condition) {
      const stamps = { ...condition.stamps };
      for (const [pointer, stamp] of Object.entries(view.stamps))
        if (await matchesForward(stamps[pointer], stamp, requestIdentity)) stamps[pointer] = stamp;
      edit.expectedRevision = JSON.stringify({ ...condition, lifetime, stamps });
    } else {
      edit.observedLifetime = { ...condition, lifetime };
    }
  }
  if (!edit.base) return;
  const stamps = original.base?.stamps ?? {};
  let seen = stamps;
  if (unwrap) seen = { ...movedValueStamps(stamps), ...(stamps[""] && { "": stamps[""] }) };
  else if (original.recordId !== edit.recordId && collection)
    seen = Object.fromEntries(
      Object.entries(stamps).map(([pointer, stamp]) => [
        pointer.startsWith("/value") ? `/value${pointer}` : pointer,
        stamp,
      ]),
    );
  if (await matchesForward(original.base?.lifetime ?? original.condition?.lifetime, view.lifetime, requestIdentity))
    edit.base = {
      ...edit.base,
      exists: true,
      lifetime: view.lifetime,
      deleted: view.deleted,
      ...(view.deleted && edit.deleted === false && { stamps: { ...view.stamps } }),
    };
  for (const [pointer, stamp] of Object.entries(view.stamps))
    if (await matchesForward(seen[pointer], stamp, requestIdentity))
      edit.base = { ...edit.base, stamps: { ...edit.base.stamps, [pointer]: stamp } };
};
