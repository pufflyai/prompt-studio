import { joinPath, splitPath } from "./paths";
import type { CountQuery, KindSchema, WindowQuery } from "./types";

const pathKey = (field: string) =>
  field === "id" ? "id" : joinPath(...(field.startsWith("/") ? splitPath(field) : field.split(".")));

const matchesPrefix = (fields: string[], where: Set<string>) =>
  fields.length >= where.size && fields.slice(0, where.size).every((field) => where.has(field));

/** A bounded result must also have an indexed seek, rather than sort an owner's collection. */
export const assertQueryShape = (
  definition: KindSchema,
  query: Omit<WindowQuery, "kind"> | Omit<CountQuery, "kind">,
) => {
  if ("prefix" in query || "offset" in query) throw new Error("Unsupported record query option");
  const where = new Set(Object.keys(query.where ?? {}).map(pathKey));
  // An exact primary-key lookup can inspect its single row without another declared index.
  if (where.has("id") && typeof query.where?.id === "string") return;
  const order = "limit" in query ? pathKey(query.orderBy ?? "id") : undefined;
  const group = "groupBy" in query && query.groupBy ? pathKey(query.groupBy) : undefined;
  const indexes = [["id"], ...(definition.indexes ?? [])];
  for (const index of indexes) {
    const fields = index.map(pathKey);
    if (!matchesPrefix(fields, where)) continue;
    const next = fields[where.size] ?? "id";
    if (order && order !== next) continue;
    if (group && group !== next && !where.has(group)) continue;
    return;
  }
  throw new Error("Record query requires a declared equality prefix and ordering index");
};
