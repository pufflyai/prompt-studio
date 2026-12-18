import type { ContractRef, WebviewCapabilityDeclaration } from "pstdio-api-contracts/extension-kernel";
import { contractRefId, artifactMountId as hostArtifactMountId } from "pstdio-api-contracts/extension-kernel";

/** An artifact mount reference: the contribution, its ref, or the mount's local id. */
export type ArtifactMountKey = string | { id: string };

/** @deprecated Host-only. Hosts import `artifactMountId` from `pstdio-api-contracts`. */
export const artifactMountId = hostArtifactMountId;

/**
 * Declare webview read access to one artifact mount the extension defines.
 * Each mount is a separate grant; there is no wildcard.
 *
 * @example
 *   capabilities: ["commands.execute", artifactsRead(runArtifacts)]
 */
export const artifactsRead = (mount: ArtifactMountKey): WebviewCapabilityDeclaration =>
  `artifacts.read:${artifactMountId(mount)}`;

/**
 * Declare webview lookup of the commands that implement one contract.
 * Each contract is a separate grant; there is no wildcard.
 *
 * @example
 *   capabilities: ["commands.execute", commandsDiscover(dashboardContracts.dataSourceQuery)]
 */
export const commandsDiscover = (contract: Pick<ContractRef, "extensionId" | "id">): WebviewCapabilityDeclaration =>
  `commands.discover:${contractRefId(contract)}`;
