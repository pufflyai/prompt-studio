import { createHash } from "node:crypto";
import { ownerOf } from "../store/registry";

export interface NativeFieldBinding {
  projectId: string;
  /** Exact shared/private space identity, including the complete private origin/account pair. */
  spaceKey: string;
  ownerId: string;
  itemId: string;
  kind: string;
  path: string;
  lifetime: string;
}

export const nativeHash = (bytes: string | Uint8Array) => createHash("sha256").update(bytes).digest("hex");
export const nativeBindingKey = (binding: NativeFieldBinding) => {
  if (
    Object.values(binding).some((value) => typeof value !== "string" || !value || value.includes("\0")) ||
    ownerOf(binding.kind) !== binding.ownerId ||
    !binding.path.startsWith("/") ||
    /~(?![01])/.test(binding.path)
  )
    throw new Error("Invalid native field binding");
  return JSON.stringify([
    binding.projectId,
    binding.spaceKey,
    binding.ownerId,
    binding.itemId,
    binding.kind,
    binding.path,
    binding.lifetime,
  ]);
};

export const nativeAuthorityId = (homeId: string, spaceKey: string, replicaId: string) => {
  if ([homeId, spaceKey, replicaId].some((value) => !value || value.includes("\0")))
    throw new Error("Invalid native local authority");
  return nativeHash(JSON.stringify([homeId, spaceKey, replicaId]));
};

export interface NativeEvidenceScope {
  localAuthorityId: string;
  field: NativeFieldBinding;
}
export const nativeEvidenceScope = (scope: NativeEvidenceScope) => {
  if (!/^[a-f0-9]{64}$/.test(scope.localAuthorityId)) throw new Error("Invalid native authority identity");
  return nativeHash(JSON.stringify([scope.localAuthorityId, nativeBindingKey(scope.field)]));
};
