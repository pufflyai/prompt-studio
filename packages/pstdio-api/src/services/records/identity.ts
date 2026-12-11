import { createHash } from "node:crypto";
import type { RecordWindowQuery } from "pstdio-api-contracts/extension-kernel";
import type { Cursor, Json, Meta } from "pstdio-records";
import { canonicalJson } from "pstdio-sync-contracts";
import type { RecordsOwner } from "./types";

const localName = /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
export const assertOwner = (owner: string) => {
  if (!localName.test(owner)) throw new Error("Invalid records owner");
};
export const kindName = (owner: string, kind: string) => {
  assertOwner(owner);
  if (!localName.test(kind)) throw new Error("Record kind must be a declared local name");
  return `${owner}/${kind}`;
};
export const recordId = (owner: string, id: string) => {
  assertOwner(owner);
  if (typeof id !== "string" || !id || id.includes("\0")) throw new Error("Record ID must be nonempty text");
  return `${owner}:${id}`;
};
export const localId = (owner: string, id: string) => (id.startsWith(`${owner}:`) ? id.slice(owner.length + 1) : id);

export const ownerKey = (input: RecordsOwner) =>
  JSON.stringify([
    input.projectId,
    input.space?.type ?? "project",
    input.space?.type === "private" ? input.space.userId : null,
  ]);
export const requestHash = (value: unknown) =>
  createHash("sha256")
    .update(canonicalJson(value as Json))
    .digest("hex");
export const operationId = (device: string, owner: string, operation: string) => {
  if (typeof operation !== "string" || !operation) throw new Error("Operation ID must be nonempty text");
  return `${device}:operation:${requestHash([owner, operation])}`;
};
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
const decode = (value: string) => {
  try {
    return JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid records cursor");
  }
};
export const position = (key: string, meta: Meta, local: readonly [string, number]) =>
  encode([1, key, meta.epoch, meta.appliedPos, local]);
export const localObservation = (token: string) => decode(token)[4] as unknown;
export const observedBase = (token: string | undefined, key: string, meta: Meta) => {
  if (token === undefined) return undefined;
  const value = decode(token);
  if (!Array.isArray(value) || value.length !== 5 || value[0] !== 1 || value[1] !== key)
    throw new Error("Observation belongs to another records space");
  if (value[2] !== meta.epoch) throw new Error("observation_expired");
  if (!Number.isSafeInteger(value[3]) || value[3] < 0 || value[3] > meta.appliedPos)
    throw new Error("Invalid observed position");
  return value[3] as number;
};
const queryKey = (owner: RecordsOwner, query: RecordWindowQuery) =>
  requestHash([ownerKey(owner), owner.ownerId, query.kind, query.where ?? {}, query.orderBy ?? "id", !!query.desc]);
export const encodeCursor = (owner: RecordsOwner, query: RecordWindowQuery, cursor: Cursor | null) =>
  cursor ? encode([1, queryKey(owner, query), cursor]) : null;
export const decodeCursor = (owner: RecordsOwner, query: RecordWindowQuery) => {
  if (!query.after) return undefined;
  const value = decode(query.after);
  if (!Array.isArray(value) || value.length !== 3 || value[0] !== 1 || value[1] !== queryKey(owner, query))
    throw new Error("Cursor belongs to another records query");
  if (!Array.isArray(value[2]) || value[2].length !== 2 || typeof value[2][1] !== "string")
    throw new Error("Invalid records cursor");
  return value[2] as Cursor;
};
