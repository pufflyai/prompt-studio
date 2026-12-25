import { extensionTransportName } from "pst-api-contracts/extension-host";
import { resolvePstStatePath } from "pst-paths";
import { serviceAddress } from "pst-sync/relay";
import { historyOwnerKey } from "../core-records/history/identity";
import { personalIndexLogName } from "../personal-history/index-projection-sync";
import { sessionLogName } from "../personal-history/log-publisher";
import { genericSessionLogName } from "../personal-history/log-stream";
import { privateFile } from "../records/space-file";
import { createLegacyBridge } from "../relay/legacy-bridge";
import type { HistoryPlan } from "./private-history";
import type { RecordInput } from "./record-stage";

type Project = RecordInput["projects"][number];
const privateDocuments = async (home: string, project: Project, history: HistoryPlan) => {
  const space = project.personal;
  if (
    !space ||
    space.projectId !== project.workbenchId ||
    space.spaceOwner !== project.accountId ||
    history.userId !== historyOwnerKey(project) ||
    history.owner.skipped
  )
    throw new Error("Incomplete legacy relay conversion: unverified private history");
  const bridge = createLegacyBridge(project, resolvePstStatePath({ env: { PSTDIO_HOME: home } }));
  const owners: { documentId: string; after: number; skipped: boolean; receipt?: number }[] = [];
  const append = async (name: string, after: number) => {
    const documentId = await space.documentId(name);
    const receipt = await bridge.head(project.accountId, documentId);
    if (receipt !== undefined && receipt !== after) throw new Error("Legacy private receipt and cursor disagree");
    if (after || receipt !== undefined)
      owners.push({ documentId, after, skipped: false, ...(receipt !== undefined && { receipt }) });
  };
  if (history.seen?.id !== history.owner.id) {
    const indexId = await space.documentId(JSON.stringify(["pstdio.personal-history", "records-v3"]));
    const receipt = await bridge.documentHead(project.accountId, indexId, () =>
      history.source.checkpointState(project.workbenchId, history.owner.extensionId, "records"),
    );
    if (receipt !== undefined) owners.push({ documentId: indexId, after: receipt, skipped: false, receipt });
    for (const [writer, after] of await history.source.privateCursors(history.owner.id))
      await append(personalIndexLogName(writer), after);
    for (const { session, writer, seq, format } of await history.source.privateTranscriptHeads(history.owner.id))
      await append(format ? genericSessionLogName(session, writer) : sessionLogName(session), Number(seq));
  }
  if (history.seen) {
    const seen = history.seen;
    await append(extensionTransportName(seen.extensionId, "record-stream-v2"), seen.after);
  }
  return owners;
};
export const privateRelay = async (input: RecordInput, projectId: string, file: string, history?: HistoryPlan) => {
  const project = input.projects.find((p) => p.workbenchId === projectId);
  if (!project) {
    if (history) throw new Error("Incomplete legacy relay conversion: missing private history space");
    return;
  }
  if (file !== privateFile(historyOwnerKey(project))) throw new Error("Unexpected private relay account");
  // Preferences have no v1 document. Any frozen document missing from the
  // cloned private index prevents automatic founding at the transport.
  const owners = history ? await privateDocuments(input.home, project, history) : [];
  return { projectId, spaceOwner: project.accountId, origin: serviceAddress(project.relayOrigin), owners };
};
