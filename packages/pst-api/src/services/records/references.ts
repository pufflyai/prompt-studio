import type { Json } from "pstdio-records";
import { kindName, recordId } from "./identity";

/** Host-only core records may address another declared item's owner without requalifying it. */
export const coreItemReference = (ownerId: string, kind: string, id: string) => {
  kindName(ownerId, kind);
  const target = recordId(ownerId, id);
  return { target, details: { coreItemTarget: { ownerId, kind, id } } };
};

export const coreReferenceTarget = (value: Json | undefined, id: string, writer: string) => {
  if (writer !== "core" || !value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const target = value.coreItemTarget;
  if (!target || typeof target !== "object" || Array.isArray(target)) return undefined;
  if (typeof target.ownerId !== "string" || typeof target.kind !== "string" || typeof target.id !== "string")
    return undefined;
  const reference = coreItemReference(target.ownerId, target.kind, target.id);
  return id === reference.target ? { ownerId: target.ownerId, kind: target.kind, id: target.id } : undefined;
};

export interface LocalReferenceTarget {
  type: "session" | "workspace" | "file";
  id: string;
}
/** Host-created external addresses remain distinct from similarly named owner-local records. */
export const localReferenceTarget = (value: Json | undefined, id: string, writer?: string) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const target = value.localTarget;
  if (!target || typeof target !== "object" || Array.isArray(target)) return undefined;
  if (target.extensionId !== undefined && target.extensionId !== "pstdio") return undefined;
  if (
    typeof target.id !== "string" ||
    !target.id ||
    typeof target.type !== "string" ||
    id !== `${target.type}:${target.id}`
  )
    return undefined;
  if (writer === "core" && target.type === "extension-upgrade-review")
    return { type: target.type, id: target.id } as const;
  if (target.type !== "session" && target.type !== "workspace" && target.type !== "file") return undefined;
  return { type: target.type, id: target.id } satisfies LocalReferenceTarget;
};
