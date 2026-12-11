import type { Json } from "pstdio-records";

export interface LocalReferenceTarget {
  type: "session" | "workspace" | "file";
  id: string;
}
/** Host-created external addresses remain distinct from similarly named owner-local records. */
export const localReferenceTarget = (value: Json | undefined, id: string) => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const target = value.localTarget;
  if (!target || typeof target !== "object" || Array.isArray(target)) return undefined;
  if (target.type !== "session" && target.type !== "workspace" && target.type !== "file") return undefined;
  if (target.extensionId !== undefined && target.extensionId !== "pstdio") return undefined;
  if (typeof target.id !== "string" || !target.id || id !== `${target.type}:${target.id}`) return undefined;
  return { type: target.type, id: target.id } satisfies LocalReferenceTarget;
};
