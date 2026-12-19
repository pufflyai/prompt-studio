import { createHash } from "node:crypto";
import type { JsonObject } from "pstdio-api-contracts/extension-kernel";
import type { ExtensionConnectionCheck } from "../db/sqlite-schema/credentials";
import { type CredentialKey, globalCredentialKey } from "./credentials";

export interface ConnectionConfiguration {
  id: string;
  base_url: string;
  auth_type: "bearer" | "header";
  auth_header_name: string | null;
  config_json: JsonObject;
  created_at: string;
}
export const connectionPreference = (key: CredentialKey) => ({
  scope: key.projectId === null ? ("global" as const) : ("project" as const),
  scopeId: key.projectId ?? "",
  extensionId: key.extensionId,
  key: `connection:${key.contributionId}`,
  ...(key.projectId !== null && { projectId: key.projectId }),
});
export const connectionCheckPreference = (key: CredentialKey) => ({
  scope: key.projectId === null ? ("global" as const) : ("project" as const),
  scope_id: key.projectId ?? "",
  extension_id: key.extensionId,
  project_id: key.projectId,
  key: `connection-check:${key.contributionId}`,
});
export const configuredCredentialKey = (key: CredentialKey, projectId = key.projectId) =>
  key.projectId === null ? globalCredentialKey(key) : { ...key, projectId };
export const credentialVersion = (ref: string) => createHash("sha256").update(ref).digest("hex");
export const connectionCheckValue = (check: ExtensionConnectionCheck, ref: string) => ({
  credentialVersion: credentialVersion(ref),
  check,
});
