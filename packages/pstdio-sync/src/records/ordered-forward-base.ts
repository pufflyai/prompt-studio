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

const forwardedStamps = async (
  seen: Record<string, string>,
  current: Record<string, string>,
  requestIdentity: RequestIdentity,
) => {
  const translated: Record<string, string> = {};
  for (const [pointer, stamp] of Object.entries(current))
    if (await matchesForward(seen[pointer], stamp, requestIdentity)) translated[pointer] = stamp;
  return translated;
};

// Preserve every guard except an identity proven to be the original save's own forward.
const translateCompanionGuard = async (
  edit: OrderedEdit,
  condition: OrderedOperation["edits"][number]["condition"],
  view: OrderedRecord,
  requestIdentity: RequestIdentity,
) => {
  if (!condition || !(edit.expectedRevision || edit.observedLifetime)) return;
  const lifetime = (await matchesForward(condition.lifetime, view.lifetime, requestIdentity))
    ? view.lifetime
    : condition.lifetime;
  if ("stamps" in condition) {
    const translated = await forwardedStamps(condition.stamps, view.stamps, requestIdentity);
    edit.expectedRevision = JSON.stringify({ ...condition, lifetime, stamps: { ...condition.stamps, ...translated } });
  } else edit.observedLifetime = { ...condition, lifetime };
};

export const conditionForward = async (
  edit: OrderedEdit,
  original: OrderedOperation["edits"][number],
  view: OrderedRecord,
  unwrap: boolean,
  collection: boolean,
  requestIdentity: RequestIdentity,
) => {
  await translateCompanionGuard(edit, original.condition, view, requestIdentity);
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
  const translated = await forwardedStamps(seen, view.stamps, requestIdentity);
  edit.base = { ...edit.base, stamps: { ...edit.base.stamps, ...translated } };
};
