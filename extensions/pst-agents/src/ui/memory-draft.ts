import type { MemoryOperation } from "../memory";

export interface MemoryDraft {
  entryId: string;
  isNew: boolean;
  content: string;
  // Undefined follows the latest saved category until the user picks a value.
  category?: string;
  revision: string;
  remove?: boolean;
}

export function entryOperation(
  edit: MemoryDraft,
  latest?: { content: string; category?: string },
): MemoryOperation | undefined {
  const { entryId, category } = edit;
  if (edit.remove) return { kind: "remove", entryId };
  const move = category !== undefined && category !== (latest?.category ?? "general");
  if (!edit.isNew && edit.content.trim() === latest?.content.trim()) {
    return move ? { kind: "categorize", entryId, category } : undefined;
  }
  return {
    entryId,
    ...(move || edit.isNew ? { category } : {}),
    kind: edit.isNew ? "add" : "replace",
    content: edit.content,
    provenance: [{ kind: edit.isNew ? "user-authored" : "correction" }],
  };
}
