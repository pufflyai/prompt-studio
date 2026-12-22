import { NativeDocumentRoomError } from "pst-api-contracts";
import { type NativeContext, type NativeFieldBinding, nativeBindingKey } from "pstdio-records";
import type { NativeSignerLease } from "./types";

interface Receipt {
  purpose: "records-editor-resume-v1";
  context: NativeContext;
  next: number;
}

export const editorProof = (signer: NativeSignerLease, context: NativeContext, next: number) => {
  const signed = signer.sign<Receipt>({ purpose: "records-editor-resume-v1", context, next });
  return Buffer.from(JSON.stringify(signed)).toString("base64url");
};

export const readEditorProof = (signer: NativeSignerLease, field: NativeFieldBinding, value: string) => {
  try {
    const bytes = Buffer.from(value, "base64url");
    if (bytes.toString("base64url") !== value) throw new Error("Invalid encoding");
    const receipt = signer.verify<Receipt>(JSON.parse(bytes.toString()));
    if (
      receipt.purpose === "records-editor-resume-v1" &&
      Number.isSafeInteger(receipt.next) &&
      receipt.next > 0 &&
      nativeBindingKey(receipt.context.binding) === nativeBindingKey(field)
    )
      return receipt;
  } catch {
    // All invalid proofs have the same externally visible result.
  }
  throw new NativeDocumentRoomError("missing_history", "This editor cannot resume its original text history");
};
