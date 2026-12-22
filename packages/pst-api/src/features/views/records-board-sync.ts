import { isDeepStrictEqual } from "node:util";
import { apiLogger } from "../../lib/logger";
import type { createProjectWork } from "../../services/project-work";
import type { RecordsService } from "../../services/records/types";
import type { EventBus } from "../sync/event-bus";
import { isSavedViewIndex } from "./records-board-index";
import { readRecordsBoardSnapshot, type SavedViewSource } from "./records-board-snapshot";

type Snapshot = Awaited<ReturnType<typeof readRecordsBoardSnapshot>>;
type Row = Snapshot[keyof Snapshot][number];
const tables = ["board_views", "board_default_views"] as const;
const emptyRows = () => ({
  board_views: new Map<string, Snapshot["board_views"][number]>(),
  board_default_views: new Map<string, Snapshot["board_default_views"][number]>(),
});
type Rows = ReturnType<typeof emptyRows>;

/** Disposable read projection for the existing native dashboard stream. Records remain authoritative. */
export const createRecordsBoardSync = (input: {
  records: RecordsService;
  projectWork?: Pick<ReturnType<typeof createProjectWork>, "readDuringCleanup">;
  eventBus: EventBus;
  projectIds: () => Promise<string[]>;
}) => {
  let closed = false;
  let initialized = false;
  let tail = Promise.resolve();
  const cached = new Map<string, { source: SavedViewSource; rows: Rows }>();
  const rowSources = { board_views: new Map<string, string>(), board_default_views: new Map<string, string>() };
  const deleting = new Set<string>();
  const run = <T>(action: () => Promise<T>) => {
    if (closed) return Promise.reject<T>(new Error("Saved-view sync is closed"));
    const next = tail.then(action);
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  };
  const emitChanges = (before: Rows | undefined, after: Rows) => {
    if (closed) return;
    for (const table of tables) {
      const previous = new Map<string, Row>(before?.[table]);
      for (const row of after[table].values()) {
        if (!isDeepStrictEqual(previous.get(row.id), row)) input.eventBus.emit(table, "set", row);
        previous.delete(row.id);
      }
      for (const row of previous.values()) input.eventBus.emit(table, "delete", row);
    }
  };
  const unindex = (rows: Rows) => {
    for (const table of tables) for (const id of rows[table].keys()) rowSources[table].delete(id);
  };
  const install = (key: string, source: SavedViewSource, snapshot: Snapshot) => {
    const before = cached.get(key)?.rows;
    if (before) unindex(before);
    const rows = {
      board_views: new Map(snapshot.board_views.map((row) => [row.id, row])),
      board_default_views: new Map(snapshot.board_default_views.map((row) => [row.id, row])),
    };
    for (const table of tables) for (const id of rows[table].keys()) rowSources[table].set(id, key);
    cached.set(key, { source, rows });
    return { before, rows };
  };
  const removeProject = (projectId: string, emit: boolean) => {
    for (const [key, entry] of cached) {
      if (entry.source.projectId !== projectId) continue;
      cached.delete(key);
      unindex(entry.rows);
      if (emit) emitChanges(entry.rows, emptyRows());
    }
  };
  const refresh = async (projectId: string, emit: boolean, changedKinds?: string[]) => {
    if (deleting.has(projectId)) return;
    const kinds = await input.records.projectKinds(projectId);
    for (const definition of kinds) {
      if (
        !definition.indexes.some(isSavedViewIndex) ||
        (changedKinds && !changedKinds.includes(`${definition.ownerId}/${definition.kind}`))
      )
        continue;
      const source = { projectId, ...definition };
      const key = JSON.stringify([projectId, source.ownerId, source.kind]);
      // The dashboard still needs a consistent snapshot while extension work
      // is frozen. Only the host read runs here, never the event subscribers.
      const read = () => readRecordsBoardSnapshot(input.records, source);
      const snapshot = await (input.projectWork?.readDuringCleanup(projectId, read) ?? read());
      if (closed) throw new Error("Saved-view sync is closed");
      if (deleting.has(projectId)) return;
      const { before, rows } = install(key, source, snapshot);
      if (emit) emitChanges(before, rows);
    }
  };
  const failed = (err: unknown) => {
    if (!closed) apiLogger.warn({ err, event: "views.sync_projection_failed" }, "Saved-view stream projection failed");
  };
  const stopRecords = input.records.subscribeProjectChanges((event) => {
    void run(() => refresh(event.projectId, true, event.kinds)).catch((error) => {
      if (!deleting.has(event.projectId)) failed(error);
    });
  });
  const stopProjects = input.eventBus.subscribe((event) => {
    if (event.op === "delete" && (event.table === "board_views" || event.table === "board_default_views")) {
      const id = (event.data as { id?: unknown })?.id;
      if (typeof id !== "string") return;
      const key = rowSources[event.table].get(id);
      if (key !== undefined) cached.get(key)?.rows[event.table].delete(id);
      rowSources[event.table].delete(id);
      return;
    }
    if (event.table !== "projects" || event.op !== "delete") return;
    const projectId = (event.data as { id?: unknown })?.id;
    if (typeof projectId !== "string") return;
    deleting.add(projectId);
    void run(async () => {
      removeProject(projectId, true);
      deleting.delete(projectId);
    }).catch(failed);
  });
  return {
    snapshot: (onlyProject?: string) =>
      run(async () => {
        if (onlyProject !== undefined) {
          // A deletion needs only this project's rows. Other projects may be
          // draining their own work and cannot be opened for this cleanup.
          await refresh(onlyProject, initialized);
        } else {
          const projects = new Set(await input.projectIds());
          for (const { source } of [...cached.values()])
            if (!projects.has(source.projectId)) removeProject(source.projectId, initialized);
          for (const projectId of projects) await refresh(projectId, initialized);
          initialized = true;
        }
        const entries = [...cached.values()].filter(
          ({ source }) => onlyProject === undefined || source.projectId === onlyProject,
        );
        return {
          board_views: entries.flatMap(({ rows }) => [...rows.board_views.values()]),
          board_default_views: entries.flatMap(({ rows }) => [...rows.board_default_views.values()]),
        };
      }),
    async close() {
      closed = true;
      stopRecords();
      stopProjects();
      await tail;
      cached.clear();
      for (const table of tables) rowSources[table].clear();
      deleting.clear();
    },
  };
};
