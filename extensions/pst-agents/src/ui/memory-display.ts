import { z } from "zod";
import { groupMemories, type MemoryCategory } from "../memory-categories";

const grouping = z.enum(["category", "added", "none"]);
const displaySchema = z
  .object({
    group: grouping,
    subgroup: grouping,
    order: z.enum(["newest", "oldest"]),
  })
  .refine(({ group, subgroup }) => subgroup === "none" || (group !== "none" && group !== subgroup));

export type MemoryDisplay = z.infer<typeof displaySchema>;
export const defaultDisplay: MemoryDisplay = { group: "category", subgroup: "added", order: "newest" };
export function readDisplay(value: unknown) {
  return displaySchema.safeParse(value).data ?? defaultDisplay;
}

type Grouping = MemoryDisplay["group"];
export function changeGrouping(display: MemoryDisplay, group: Grouping): MemoryDisplay {
  let subgroup = display.subgroup;
  if (group === "none") subgroup = "none";
  else if (group === subgroup) subgroup = display.group;
  return { ...display, group, subgroup };
}

interface Row {
  category?: string;
  createdAt?: string;
}
interface Bucket<T> {
  key: string;
  entries: T[];
}

function buckets<T extends Row>(
  entries: T[],
  categories: MemoryCategory[],
  by: Grouping,
  days: Intl.DateTimeFormat,
): Bucket<T>[] {
  if (by === "none") return [{ key: "", entries }];
  if (by === "category")
    return groupMemories(categories, entries).map(({ category, entries }) => ({ key: category.id, entries }));
  const dates = new Map<string, T[]>();
  for (const entry of entries) {
    const key = entry.createdAt ? days.format(new Date(entry.createdAt)) : "";
    const bucket = dates.get(key);
    if (bucket) bucket.push(entry);
    else dates.set(key, [entry]);
  }
  return [...dates].map(([key, entries]) => ({ key, entries }));
}

// Sort a copy before grouping. Local calendar days may cross UTC midnight or include a clock change.
export function memorySections<T extends Row>(
  categories: MemoryCategory[],
  entries: T[],
  display: MemoryDisplay,
  days: Intl.DateTimeFormat,
) {
  const direction = display.order === "newest" ? -1 : 1;
  const sorted = [...entries].sort((a, b) => {
    if (!a.createdAt) return b.createdAt ? 1 : 0;
    if (!b.createdAt) return -1;
    return direction * (Date.parse(a.createdAt) - Date.parse(b.createdAt));
  });
  return buckets(sorted, categories, display.group, days).map((group) => ({
    ...group,
    children: display.subgroup === "none" ? [] : buckets(group.entries, categories, display.subgroup, days),
  }));
}
