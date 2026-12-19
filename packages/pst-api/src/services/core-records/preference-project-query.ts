import type { CorePreferenceRow, CorePreferenceSync } from "pstdio-db/sqlite";
import type { Cursor } from "pstdio-records";
import { requestHash } from "../records/identity";
import type { SpaceHandle } from "../records/service";
import type { LocalRecordServices, RecordsOwner } from "../records/types";
import { devicePreference, preferenceAfter, preferenceCursor, storedPreference } from "./preferences-layout";
import type { createPreferenceStore, PreferenceTargets } from "./preferences-store";

export interface ProjectPreferenceQuery {
  projectId: string;
  extensionId?: string;
  sync?: CorePreferenceSync;
  keyPrefix?: string;
  limit: number;
  after?: string;
}
const modes = ["device", "personal", "team"] as const;
const boundary = (scope: string, cursor: string | undefined, length: number) => {
  const raw = preferenceAfter(scope, cursor);
  if (!raw) return { phase: 0, after: undefined as string | undefined };
  let value: { phase: number; after?: string };
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Invalid project preferences cursor");
  }
  if (
    !Number.isInteger(value.phase) ||
    value.phase < 0 ||
    value.phase >= length ||
    (value.after !== undefined && typeof value.after !== "string")
  )
    throw new Error("Invalid project preferences cursor");
  return value;
};
export const createProjectPreferenceQuery = (input: {
  local: LocalRecordServices;
  open: (owner: RecordsOwner) => Promise<SpaceHandle>;
  store: ReturnType<typeof createPreferenceStore>;
  targets: (query: ProjectPreferenceQuery) => Promise<PreferenceTargets>;
  recover: (query: ProjectPreferenceQuery, selected: PreferenceTargets) => Promise<void>;
}) => {
  const page = async (
    query: ProjectPreferenceQuery,
    mode: CorePreferenceSync,
    selected: PreferenceTargets,
    after?: string,
  ) => {
    if (mode === "device") {
      const rows = input.local.preferences.queryProject({ ...query, after });
      return { rows: rows.rows.map((row) => devicePreference(row)!), next: rows.next };
    }
    if (mode === "personal" && !selected.privateOwner) return { rows: [], next: null };
    const handle = await input.open({
      projectId: query.projectId,
      ownerId: "core",
      ...(mode === "personal" && {
        space: { type: "private", userId: selected.privateOwner!.namespace },
        signal: selected.privateOwner!.signal,
      }),
    });
    await handle.store.durable();
    selected.privateOwner?.signal.throwIfAborted();
    let cursor: Cursor | undefined;
    if (after) {
      cursor = JSON.parse(Buffer.from(after, "base64url").toString());
      if (!Array.isArray(cursor) || cursor.length !== 2 || typeof cursor[1] !== "string")
        throw new Error("Invalid project preferences cursor");
    }
    const result = handle.store.query({
      kind: "core/preference",
      limit: query.limit,
      after: cursor,
      where: { present: true, ...(query.extensionId && { extensionId: query.extensionId }) },
      ...(query.keyPrefix !== undefined && { prefix: { field: "key", value: query.keyPrefix } }),
    });
    return {
      rows: result.rows.map((row) => storedPreference(row.val)!),
      next: result.next ? Buffer.from(JSON.stringify(result.next)).toString("base64url") : null,
    };
  };
  const shadowed = async (row: CorePreferenceRow, mode: CorePreferenceSync, selected: PreferenceTargets) => {
    const key = {
      scope: row.scope,
      scopeId: row.scopeId,
      extensionId: row.extensionId,
      key: row.key,
      projectId: selected.projectId,
    };
    for (const higher of modes.slice(0, modes.indexOf(mode)))
      if (await input.store.read(higher, key, selected)) return true;
    return false;
  };
  return async (query: ProjectPreferenceQuery) => {
    if (!Number.isInteger(query.limit) || query.limit < 1 || query.limit > 200)
      throw new Error("Preferences limit must be1..200");
    const selected = await input.targets(query);
    await input.recover(query, selected);
    const selectedModes = query.sync ? [query.sync] : modes;
    const scope = requestHash([
      query.projectId,
      query.extensionId ?? null,
      query.sync ?? null,
      query.keyPrefix ?? null,
      selected.privateOwner?.namespace ?? null,
    ]);
    const seek = boundary(scope, query.after, selectedModes.length);
    const mode = selectedModes[seek.phase]!;
    const result = await page(query, mode, selected, seek.after);
    const rows: CorePreferenceRow[] = [];
    for (const row of result.rows) if (query.sync || !(await shadowed(row, mode, selected))) rows.push(row);
    selected.privateOwner?.signal.throwIfAborted();
    const nextPhase = result.next ? seek.phase : seek.phase + 1;
    const next =
      nextPhase >= selectedModes.length
        ? null
        : preferenceCursor(scope, JSON.stringify({ phase: nextPhase, ...(result.next && { after: result.next }) }));
    return { rows, next };
  };
};
