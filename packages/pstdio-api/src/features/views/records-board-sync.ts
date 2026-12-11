import { isDeepStrictEqual } from "node:util";
import { apiLogger } from "../../lib/logger";
import type { RecordsService } from "../../services/records/types";
import type { EventBus } from "../sync/event-bus";
import { isSavedViewIndex } from "./records-board-index";
import { readRecordsBoardSnapshot, type SavedViewSource } from "./records-board-snapshot";

type Snapshot = Awaited<ReturnType<typeof readRecordsBoardSnapshot>>;
type Row = Snapshot[keyof Snapshot][number];
const tables = ["board_views", "board_default_views"] as const;

/** Disposable read projection for the existing native dashboard stream. Records remain authoritative. */
export const createRecordsBoardSync = (input: {
  records: RecordsService;
  eventBus: EventBus;
  projectIds: () => Promise<string[]>;
}) => {
  let closed = false;
  let initialized = false;
  let tail = Promise.resolve();
  const cached = new Map<string, { source: SavedViewSource; snapshot: Snapshot }>();
  const run = <T>(action: () => Promise<T>) => {
    if (closed) return Promise.reject<T>(new Error("Saved-view sync is closed"));
    const next = tail.then(action);
    tail = next.then(
      () => {},
      () => {},
    );
    return next;
  };
  const emitChanges = (before: Snapshot | undefined, after: Snapshot) => {
    if (closed) return;
    for (const table of tables) {
      const previous = new Map<string, Row>((before?.[table] ?? []).map((row) => [row.id, row]));
      for (const row of after[table]) {
        if (!isDeepStrictEqual(previous.get(row.id), row)) input.eventBus.emit(table, "set", row);
        previous.delete(row.id);
      }
      for (const row of previous.values()) input.eventBus.emit(table, "delete", row);
    }
  };
  const removeProject = (projectId: string, emit: boolean) => {
    for (const [key, entry] of cached) {
      if (entry.source.projectId !== projectId) continue;
      cached.delete(key);
      if (emit) emitChanges(entry.snapshot, { board_views: [], board_default_views: [] });
    }
  };
  const refresh = async (projectId: string, emit: boolean, changedKinds?: string[]) => {
    const kinds = await input.records.projectKinds(projectId);
    for (const definition of kinds) {
      if (
        !definition.indexes.some(isSavedViewIndex) ||
        (changedKinds && !changedKinds.includes(`${definition.ownerId}/${definition.kind}`))
      )
        continue;
      const source = { projectId, ...definition };
      const key = JSON.stringify([projectId, source.ownerId, source.kind]);
      const snapshot = await readRecordsBoardSnapshot(input.records, source);
      if (closed) throw new Error("Saved-view sync is closed");
      const before = cached.get(key)?.snapshot;
      cached.set(key, { source, snapshot });
      if (emit) emitChanges(before, snapshot);
    }
  };
  const failed = (err: unknown) => {
    if (!closed) apiLogger.warn({ err, event: "views.sync_projection_failed" }, "Saved-view stream projection failed");
  };
  const stopRecords = input.records.subscribeProjectChanges((event) => {
    void run(() => refresh(event.projectId, true, event.kinds)).catch(failed);
  });
  const stopProjects = input.eventBus.subscribe((event) => {
    if (event.table !== "projects" || event.op !== "delete") return;
    const projectId = (event.data as { id?: unknown })?.id;
    if (typeof projectId === "string") void run(async () => removeProject(projectId, true)).catch(failed);
  });
  return {
    snapshot: () =>
      run(async () => {
        const projects = new Set(await input.projectIds());
        for (const { source } of [...cached.values()])
          if (!projects.has(source.projectId)) removeProject(source.projectId, initialized);
        for (const projectId of projects) await refresh(projectId, initialized);
        initialized = true;
        return {
          board_views: [...cached.values()].flatMap(({ snapshot }) => snapshot.board_views),
          board_default_views: [...cached.values()].flatMap(({ snapshot }) => snapshot.board_default_views),
        };
      }),
    async close() {
      closed = true;
      stopRecords();
      stopProjects();
      await tail;
      cached.clear();
    },
  };
};
