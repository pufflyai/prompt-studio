import type { CorePreferenceKey, CorePreferenceRow } from "pstdio-db/sqlite";
import { z } from "zod";
import { requestHash } from "../records/identity";

const scopeSchema = z.enum(["global", "user", "project", "device", "workspace", "session", "resource"]);
export const preferenceScope = (scope: string) => scopeSchema.parse(scope);
export const preferenceNamespace = (key: Omit<CorePreferenceKey, "key">) =>
  JSON.stringify([preferenceScope(key.scope), key.scopeId, key.extensionId]);
export const preferenceId = (key: CorePreferenceKey) =>
  `preference:${requestHash([preferenceNamespace(key), key.key])}`;
export const preferenceProject = (key: Omit<CorePreferenceKey, "key">) =>
  key.projectId ?? (key.scope === "project" ? key.scopeId : undefined);
export const localPreferenceKey = (key: CorePreferenceKey) => ({
  scope: preferenceScope(key.scope),
  scope_id: key.scopeId,
  extension_id: key.extensionId,
  key: key.key,
  project_id: preferenceProject(key) ?? null,
});

const rowSchema = z.object({
  scope: scopeSchema,
  scopeId: z.string(),
  extensionId: z.string(),
  key: z.string(),
  sync: z.enum(["device", "team", "personal"]),
  updatedAt: z.string(),
  projectId: z.string().nullable(),
});
export const storedPreference = (value: Record<string, unknown> | undefined) => {
  if (!value || value.present === false) return null;
  if (value.present !== true || !("value" in value)) throw new Error("Invalid core preference item");
  return { ...rowSchema.parse(value), value: value.value } as CorePreferenceRow;
};
export const devicePreference = (
  row: {
    scope: string;
    scope_id: string;
    extension_id: string;
    key: string;
    value: unknown;
    project_id: string | null;
    updated_at: string;
  } | null,
) =>
  row
    ? ({
        scope: row.scope,
        scopeId: row.scope_id,
        extensionId: row.extension_id,
        key: row.key,
        value: row.value,
        projectId: row.project_id,
        updatedAt: row.updated_at,
        sync: "device",
      } as CorePreferenceRow)
    : null;

export const preferenceCursor = (scope: string, key: string) =>
  Buffer.from(JSON.stringify([1, scope, key])).toString("base64url");
export const preferenceAfter = (scope: string, cursor?: string) => {
  if (!cursor) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
  } catch {
    throw new Error("Invalid preferences cursor");
  }
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    value[0] !== 1 ||
    value[1] !== scope ||
    typeof value[2] !== "string"
  )
    throw new Error("Preferences cursor belongs to another namespace");
  return value[2] as string;
};

export const mergePreferencePages = (
  pages: { rows: CorePreferenceRow[]; next: string | null }[],
  limit: number,
  scope: string,
) => {
  const distinct = new Map<string, CorePreferenceRow>();
  for (const page of pages) for (const row of page.rows) if (!distinct.has(row.key)) distinct.set(row.key, row);
  const all = [...distinct.values()].sort((a, b) => Buffer.compare(Buffer.from(a.key), Buffer.from(b.key)));
  const rows = all.slice(0, limit);
  const more = all.length > rows.length || pages.some((page) => page.next);
  return { rows, next: rows.length && more ? preferenceCursor(scope, rows.at(-1)!.key) : null };
};
