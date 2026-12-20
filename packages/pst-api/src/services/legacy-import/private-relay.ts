import { resolvePstStatePath } from "pst-paths";
import { serviceAddress } from "pst-sync/relay";
import { historyOwnerKey } from "../core-records/history/identity";
import { personalIndexLogName } from "../personal-history/index-projection-sync";
import { privateFile } from "../records/space-file";
import { createLegacyBridge } from "../relay/legacy-bridge";
import type { HistoryPlan } from "./private-history";
import type { RecordInput } from "./record-stage";

export const privateRelay = async (input: RecordInput, projectId: string, file: string, history?: HistoryPlan) => {
  const project = input.projects.find((p) => p.workbenchId === projectId);
  if (!project) {
    if (history) throw new Error("Incomplete legacy relay conversion: missing private history space");
    return;
  }
  if (file !== privateFile(historyOwnerKey(project))) throw new Error("Unexpected private relay account");
  // Preferences have no v1 document. Any frozen document missing from the
  // cloned private index prevents automatic founding at the transport.
  const owners = [];
  if (history) {
    const space = project.personal;
    if (
      !space ||
      space.projectId !== projectId ||
      space.spaceOwner !== project.accountId ||
      history.userId !== historyOwnerKey(project) ||
      history.seen ||
      history.owner.skipped
    )
      throw new Error("Incomplete legacy relay conversion: unverified private history");
    const bridge = createLegacyBridge(project, resolvePstStatePath({ env: { PSTDIO_HOME: input.home } }));
    for (const [writer, after] of await history.source.privateCursors(history.owner.id)) {
      const documentId = await space.documentId(personalIndexLogName(writer));
      const receipt = await bridge.head(project.accountId, documentId);
      if (receipt !== undefined && receipt !== after) throw new Error("Legacy private receipt and cursor disagree");
      if (after || receipt !== undefined)
        owners.push({ documentId, after, skipped: false, ...(receipt !== undefined && { receipt }) });
    }
  }
  return { projectId, spaceOwner: project.accountId, origin: serviceAddress(project.relayOrigin), owners };
};
