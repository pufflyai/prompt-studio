import { NativeDocumentRoomError } from "pst-api-contracts";
import type { RecordDraft } from "pst-sync-contracts";
import { type NativeEngine, type NativeSourceAdmission, NativeSourceUnavailable, nativeWriterId } from "pstdio-records";
import type { readEditorProof } from "./editor-proof";
import { NativeIssuerUnavailable, type NativeSignerLease } from "./types";

export type FieldDraft = RecordDraft & { draftUUID: string; originalState: string };

export const registerFieldDraft = async (
  engine: NativeEngine,
  signer: NativeSignerLease,
  admission: NativeSourceAdmission,
  proof: ReturnType<typeof readEditorProof>,
  draft: FieldDraft,
) => {
  const { context } = proof;
  const { family } = context;
  const { draftUUID, originalState, pendingBatches } = draft;
  const parent = proof.next + pendingBatches - 1;
  if (!Number.isSafeInteger(parent) || pendingBatches < 0)
    throw new NativeDocumentRoomError("invalid_frame", "Invalid draft position");
  try {
    const child = await engine.registerChild({
      admission,
      signer,
      basis: draft.exposure,
      family,
      lineageId: draftUUID,
      originalState,
      writer: { draftUUID, clientID: nativeWriterId(family, draftUUID) },
      parents: pendingBatches ? [{ context, memberSequence: parent }] : [],
    });
    if (child.kind === "registered") return child.context;
  } catch (error) {
    if (!(error instanceof NativeSourceUnavailable || error instanceof NativeIssuerUnavailable)) throw error;
  }
  throw new NativeDocumentRoomError("missing_history", "The draft's original text is unavailable");
};
