import { z } from "zod";

export const categoryId = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
export const categoryColors = [
  "gray",
  "red",
  "orange",
  "yellow",
  "green",
  "teal",
  "blue",
  "cyan",
  "purple",
  "pink",
] as const;
const category = z.strictObject({
  id: categoryId,
  name: z
    .string()
    .trim()
    .normalize()
    .min(1)
    .max(64)
    .regex(/^[^\p{Cc}\p{Cs}]+$/u),
  color: z.enum(categoryColors),
  icon: z
    .string()
    .regex(/^[a-z0-9-]{1,64}$/)
    .nullable(),
});
export type MemoryCategory = z.infer<typeof category>;

export const defaultCategories: MemoryCategory[] = [
  { id: "general", name: "General", icon: "book-open", color: "gray" },
  { id: "project", name: "Project facts", icon: "folder", color: "blue" },
  { id: "preferences", name: "Preferences", icon: "star", color: "yellow" },
  { id: "workflow", name: "Workflow", icon: "workflow", color: "purple" },
  { id: "decisions", name: "Decisions", icon: "scale", color: "teal" },
];

export const categoryList = z
  .array(category)
  .min(1)
  .max(64)
  .refine((rows) => rows.some((row) => row.id === "general"), "Keep the default category.")
  .refine((rows) => new Set(rows.map((row) => row.id)).size === rows.length, "Use a different ID for each category.")
  .refine(
    (rows) => new Set(rows.map((row) => row.name.toLowerCase())).size === rows.length,
    "Use a different name for each category.",
  );

export function groupMemories<T extends { category?: string }>(categories: MemoryCategory[], entries: T[]) {
  const groups = new Map(categories.map((category) => [category.id, { category, entries: [] as T[] }]));
  for (const entry of entries) {
    const group = groups.get(entry.category ?? "general");
    if (!group) throw new Error("Move memories to an existing category before removing their category.");
    group.entries.push(entry);
  }
  return [...groups.values()].filter((group) => group.entries.length);
}
