import { fieldKeys, isUnder, joinPath } from "./paths";
import type { CountQuery, KindSchema, WindowQuery } from "./types";

const pathKey = (field: string) => (field === "id" ? "id" : joinPath(...fieldKeys(field)));

const matchesPrefix = (fields: string[], where: Set<string>) =>
  fields.length >= where.size && fields.slice(0, where.size).every((field) => where.has(field));

export const usesDocument = (definition: KindSchema, field: string) =>
  definition.text?.some((path) => path === field || isUnder(path, field));

// A retained text graph can outlive its declaration. Only current metadata indexes read the inline value.
export const indexedMetadataPaths = (definition?: KindSchema) =>
  definition?.indexes
    ?.flat()
    .map(pathKey)
    .filter((path) => path !== "id" && !usesDocument(definition, path)) ?? [];

const supportsQuery = (index: string[], where: Set<string>, order?: string, group?: string) => {
  // The physical index always appends id as the tie-breaker. An intervening
  // column would force SQLite to sort an entire tie even for LIMIT 1.
  const fields = index.filter((field) => field !== "id").map(pathKey);
  if (!matchesPrefix(fields, where)) return false;
  const next = fields[where.size] ?? "id";
  if (order && (order !== next || fields.length > where.size + 1)) return false;
  return !group || group === next || where.has(group);
};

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
  // SQLite indexes contain metadata, not the hydrated text or its enclosing objects.
  const requiresFiles = [...where, order, group].some((field) => field && usesDocument(definition, field));
  const indexes = [["id"], ...(definition.indexes ?? [])];
  if (!requiresFiles && indexes.some((index) => supportsQuery(index, where, order, group))) return;
  throw new Error("Record query requires a declared equality prefix and ordering index");
};
