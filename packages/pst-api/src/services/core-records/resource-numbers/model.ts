import type { ResourceIdentity } from "pstdio-api-contracts/extension-kernel";
import type { JsonObject } from "pstdio-records";
import { requestHash } from "../../records/identity";
import { coreItemReference } from "../../records/references";

export interface ResourcePrefixValue extends JsonObject {
  prefix: string;
  extensionId: string;
  resourceKind: string;
  next: number;
}
export interface ResourceNumberValue extends JsonObject {
  extensionId: string;
  resourceKind: string;
  resourceId: string;
  recordKind: string;
  prefix: string;
  value: number;
  aliases: string[];
  removed: boolean;
  operationKey: string;
  requestFingerprint: string;
  ordinal: number;
  links: JsonObject;
}

export const prefixId = (prefix: string) => `resource-prefix:${prefix}`;
export const numberId = (extensionId: string, kind: string, id: string) =>
  `resource-number:${requestHash([extensionId, kind, id])}`;
export const allocationKey = (extensionId: string, operationId: string) => requestHash([extensionId, operationId]);
export const shorthandAddress = (shorthand: string) => `shorthand:${shorthand}`;
export const numberIdentity = (value: ResourceNumberValue) =>
  ({
    id: value.resourceId,
    kind: value.resourceKind,
    shorthand: `${value.prefix}-${value.value}`,
    aliases: [...value.aliases],
  }) satisfies ResourceIdentity;

export const numberRecordId = (value: ResourceNumberValue) =>
  typeof value.legacyRecordId === "string" ? value.legacyRecordId : value.resourceId;
export const initialNumberLinks = (
  value: Pick<ResourceNumberValue, "extensionId" | "recordKind" | "resourceId" | "prefix" | "value" | "aliases">,
) => {
  const item = coreItemReference(value.extensionId, value.recordKind, value.resourceId);
  return {
    [`resource:${item.target}`]: item.details,
    [`current:${shorthandAddress(`${value.prefix}-${value.value}`)}`]: true,
    ...Object.fromEntries(value.aliases.map((alias) => [`alias:${shorthandAddress(alias)}`, true])),
  };
};
const text = (value: unknown): value is string => typeof value === "string" && !!value && !value.includes("\0");
const integer = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;
export class InvalidNumberMetadataError extends Error {}
const name = (value: unknown) => text(value) && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value);
export const parsePrefix = (value: JsonObject | undefined) => {
  if (!value || !text(value.prefix) || !text(value.extensionId) || !text(value.resourceKind) || !integer(value.next))
    throw new InvalidNumberMetadataError("Invalid resource prefix metadata");
  return value as ResourcePrefixValue;
};
export const parseNumber = (value: JsonObject | undefined) => {
  if (
    !value ||
    ![
      value.extensionId,
      value.resourceKind,
      value.resourceId,
      value.recordKind,
      value.prefix,
      value.operationKey,
      value.requestFingerprint,
    ].every(text) ||
    (value.legacyRecordId != null && !text(value.legacyRecordId)) ||
    !integer(value.value) ||
    typeof value.removed !== "boolean" ||
    !Array.isArray(value.aliases) ||
    !value.aliases.every(text) ||
    !value.links ||
    typeof value.links !== "object" ||
    Array.isArray(value.links)
  )
    throw new InvalidNumberMetadataError("Invalid resource number metadata");
  if (!name(value.extensionId) || !name(value.resourceKind) || !name(value.recordKind))
    throw new InvalidNumberMetadataError("Invalid resource number owner or kind");
  if (typeof value.ordinal !== "number" || !Number.isSafeInteger(value.ordinal) || value.ordinal < 0)
    throw new InvalidNumberMetadataError("Invalid resource allocation order");
  return value as ResourceNumberValue;
};

export const aliasValue = (alias: string, prefix: string) => {
  const start = `${prefix}-`;
  if (!alias.startsWith(start)) return 0;
  const suffix = alias.slice(start.length);
  if (!/^[1-9]\d*$/.test(suffix) || !Number.isSafeInteger(Number(suffix)))
    throw new InvalidNumberMetadataError("Invalid resource alias");
  return Number(suffix);
};
