import { assetReferenceSchema } from "pstdio-api-contracts";

export const collectReferences = (value: unknown, candidates: Set<string>, orderedChanges = false) => {
  const pending = [value];
  while (pending.length && candidates.size) {
    const next = pending.pop();
    if (!next || typeof next !== "object") continue;
    // Authored saves split objects into leaf changes before publication. Their
    // digest field still pins the bytes even when no whole reference is present.
    if (orderedChanges) {
      const change = next as { path?: unknown; set?: unknown };
      if (Array.isArray(change.path) && change.path.at(-1) === "sha256" && typeof change.set === "string")
        candidates.delete(change.set);
    }
    const parsed = assetReferenceSchema.safeParse(next);
    if (parsed.success) candidates.delete(parsed.data.sha256);
    for (const child of Object.values(next)) pending.push(child);
  }
};
