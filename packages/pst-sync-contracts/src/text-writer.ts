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

export const textDocumentKeys = {
  content: "content",
  seeds: "text-seeds",
  adoptions: "text-adoptions",
  ownDeletes: "text-own-deletes",
  authors: "text-edit-authors",
  imports: "text-source-imports",
  genesisContext: "text-genesis-context",
  orderedFrontier: "ordered-text-frontier",
} as const;

// A converted graph keeps the original character IDs and immutable source
// maps. An unseeded "content" root or mixed graph is never a Records field.
const releasedRoots = new Set<string>(Object.values(textDocumentKeys));
export const recordTextRoot = (roots: ReadonlyMap<string, unknown>) => {
  if (!roots.size || (roots.size === 1 && roots.has("t"))) return "t";
  if (roots.has(textDocumentKeys.seeds) && [...roots.keys()].every((name) => releasedRoots.has(name))) return "content";
  throw new Error("Unexpected Records text root");
};
