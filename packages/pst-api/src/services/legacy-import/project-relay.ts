import { extensionTransportName } from "pst-api-contracts/extension-host";
import { resolvePstStatePath } from "pst-paths";
import { serviceAddress } from "pst-sync/relay";
import { createLegacyBridge } from "../relay/legacy-bridge";
import type { metadataRecords } from "./metadata";
import type { RecordInput } from "./record-stage";
import type { RecordOwner } from "./record-values";

type SharedDocuments = Awaited<ReturnType<typeof metadataRecords>>["sharedDocuments"];
export const projectRelay = async (
  input: RecordInput,
  projectId: string,
  owners: RecordOwner[],
  sharedDocuments: SharedDocuments,
) => {
  if (!owners.some((owner) => owner.joined)) return;
  const matches = input.projects.filter((p) => p.workbenchId === projectId);
  const project = matches[0];
  if (matches.length !== 1 || !project || project.space.projectId !== projectId || project.space.spaceOwner !== null)
    throw new Error("Missing verified legacy project space");
  const bridge = createLegacyBridge(project, resolvePstStatePath({ env: { PSTDIO_HOME: input.home } }));
  const streams = [];
  for (const owner of owners) {
    if (!owner.joined) continue;
    const documentId = await project.space.documentId(extensionTransportName(owner.extensionId, "record-stream-v2"));
    const receipt = await bridge.head(null, documentId);
    // A receipt corroborates the cloned database. It cannot advance a stale backup.
    if (receipt !== undefined && receipt !== owner.after) throw new Error("Legacy receipt and owner cursor disagree");
    streams.push({ documentId, after: owner.after, skipped: owner.skipped, ...(receipt !== undefined && { receipt }) });
  }
  // A live checkpoint is usable only if the cloned Yjs history still matches.
  for (const { name, state } of sharedDocuments) {
    const documentId = await project.space.documentId(name);
    const receipt = await bridge.documentHead(null, documentId, state);
    if (receipt !== undefined) streams.push({ documentId, after: receipt, receipt, skipped: false });
  }
  return { projectId, origin: serviceAddress(project.relayOrigin), spaceOwner: null, owners: streams };
};
