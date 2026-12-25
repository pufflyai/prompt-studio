import { gunzipSync } from "node:zlib";
import { contributionRefId } from "@pstdio/sdk/extensions";
import { createNativeSourceKey } from "pst-api-contracts";
import { openUpdate, type SyncSpace } from "pst-sync/encryption";
import { recordTextRoot } from "pst-sync-contracts";
import * as Y from "yjs";
import type { RelayContents } from "./packaged-public-text-peer.fixture";
import { uniqueDocument } from "./packaged-sync-document-key.fixture";

interface Change {
  id: string;
  kind: string;
  set?: Record<string, unknown>;
  text?: Record<string, string>;
}

const artifactChanges = (bytes: Uint8Array, extensionId: string) => {
  const batch: { saves: { changes: Change[] }[] } = JSON.parse(gunzipSync(bytes).toString("utf8"));
  return batch.saves
    .flatMap((save) => save.changes)
    .filter((change) => change.kind === `${extensionId}/pstdio.artifact-document`);
};

/** This small fixture keeps the complete update tail, including the initial artifact binding. */
export const readEncryptedPublicText = async (space: SyncSpace, contents: RelayContents) => {
  const extensionId = "paper.public-text-source";
  const mount = contributionRefId({ kind: "artifact-mount", extensionId, id: "documents" });
  const source = createNativeSourceKey(["artifact", mount, "selected"]);
  const documentId = await space.documentId("records-v2");
  const stream = uniqueDocument(contents.documents, documentId);
  if (!stream?.updates.length) throw new Error("Missing encrypted project Records updates");
  const document = new Y.Doc();
  const updates: typeof stream.updates = [];
  let selected: string | undefined;
  try {
    for (const update of stream.updates) {
      const bytes = await openUpdate(space, documentId, update);
      for (const change of artifactChanges(bytes, extensionId)) {
        if (change.set?.["/key"] === source) {
          if (selected && change.id !== selected) throw new Error("The shared source acquired two document identities");
          selected = change.id;
        }
        const edit = change.text?.["/text"];
        if (change.id !== selected || !edit) continue;
        Y.applyUpdate(document, Buffer.from(edit, "base64"));
        updates.push(update);
      }
    }
    if (!selected || !updates.length) throw new Error("The selected source has no encrypted text updates");
    return { documentId, text: document.getText(recordTextRoot(document.share)).toString(), updates };
  } finally {
    document.destroy();
  }
};
