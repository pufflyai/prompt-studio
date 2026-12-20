export interface EditorSignature {
  body: string;
  mac: string;
}

export interface RecordEditor {
  writerId: number;
  resume: string;
  family: EditorSignature;
  exposure: EditorSignature;
}

export interface RecordDraft {
  exposure: EditorSignature;
  pendingBatches: number;
}

// Both the browser and the host derive this Yjs ID from the same signed family.
// The host independently verifies the family, original graph and writer before saving.
export const deriveTextWriterId = (family: EditorSignature, draftUUID: string, hash: (value: string) => string) =>
  2 ** 32 + Number(BigInt(`0x${hash(JSON.stringify([family, draftUUID])).slice(0, 14)}`) % BigInt(2 ** 53 - 2 ** 32));
