import type { Database } from "bun:sqlite";
import { isDeepStrictEqual } from "node:util";
import { type BoardScope, boardPreferenceKey } from "../services/board-views/board-defaults";
import { boardViewBoundary, boardViewPage } from "../services/board-views/board-view-query";
import { type createBoardViewsDBService, LastBoardViewError } from "../services/board-views/board-views";
import { pageBoundary, pageLimit, queryPage } from "../services/query-page";
import type { sqlitePreferences } from "./preferences";

type Views = ReturnType<typeof createBoardViewsDBService>;
type View = NonNullable<Awaited<ReturnType<Views["get"]>>>;
type Draft = Pick<View, "title" | "settings" | "filter" | "sorts">;
type Row = Omit<View, keyof Draft | "is_default"> & { body: string };
type Preferences = ReturnType<typeof sqlitePreferences>["access"];
const now = () => new Date().toISOString();
const where = "project_id=? AND extension_id IS ? AND board_id=?";
const args = ({ project_id, extension_id, board_id }: BoardScope) => [project_id, extension_id, board_id] as const;
const order = "ORDER BY sort_order,created_at,id";
const key = (scope: BoardScope) => ({
  scope: "project" as const,
  scope_id: scope.project_id,
  extension_id: scope.extension_id ?? "",
  key: boardPreferenceKey(scope),
});
const draft = ({ title, settings, filter, sorts }: Draft) => ({ title, settings, filter, sorts });

export function createBoardTable(db: Database) {
  db.exec(`CREATE TABLE board_views(
 project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
 id TEXT NOT NULL, extension_id TEXT, board_id TEXT NOT NULL,
 sort_order INTEGER NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,
 body TEXT NOT NULL CHECK(json_valid(body)),PRIMARY KEY(project_id,id)
 ) STRICT, WITHOUT ROWID`);
}

// One preference per board owns the default, whether it names a saved or built-in view.
// A saved row exposes the selection flag derived at the same read snapshot.
function defaults(db: Database, prefs: Preferences) {
  const get = ({ project_id, extension_id, board_id }: BoardScope) => {
    const choice = prefs.lookup(key({ project_id, extension_id, board_id }));
    if (!choice) return null;
    if (typeof choice.value !== "string") throw Error("Invalid board default");
    return { project_id, extension_id, board_id, default_view_id: choice.value, updated_at: choice.updated_at };
  };
  const set = (scope: BoardScope, id: string | null, updated_at = now()) => {
    if (id === null) {
      const previous = get(scope);
      prefs.remove(key(scope));
      return previous;
    }
    prefs.write({ ...key(scope), sync: "team", value: id, updated_at });
    return get(scope);
  };
  const list = (project?: string, extension?: string) => {
    const sql = `SELECT project_id,extension_id,key,value,updated_at FROM preference_owners JOIN preferences ON id=owner
 WHERE scope='project' AND scope_id=project_id AND ((extension_id='' AND key GLOB 'board-default:native:*') OR (extension_id<>'' AND key GLOB 'board-default:extension:*'))
 ${project !== undefined ? " AND project_id=?" : ""}${extension !== undefined ? " AND extension_id=?" : ""}`;
    return db
      .query<{ project_id: string; extension_id: string; key: string; value: string; updated_at: string }, string[]>(
        sql,
      )
      .all(...[project, extension].filter((v) => v !== undefined))
      .map((row) => {
        const [_, kind, ...name] = row.key.split(":");
        const default_view_id: unknown = JSON.parse(row.value);
        if (typeof default_view_id !== "string") throw Error("Invalid board default");
        return {
          project_id: row.project_id,
          extension_id: kind === "native" ? null : row.extension_id,
          board_id: name.join(":"),
          default_view_id,
          updated_at: row.updated_at,
        };
      });
  };
  return { get, set, list };
}

export function sqliteBoardViews(db: Database, preferences: Preferences) {
  const selection = defaults(db, preferences);
  const rows = (sql: string, ...params: (string | null | number)[]) => {
    const selected = new Map<string, string | undefined>();
    return db
      .query<Row, (string | number | null)[]>(`SELECT * FROM board_views WHERE ${sql}`)
      .all(...params)
      .map(({ body, ...row }) => {
        const address = JSON.stringify(args(row));
        if (!selected.has(address)) selected.set(address, selection.get(row)?.default_view_id);
        return { ...row, ...draft(JSON.parse(body)), is_default: selected.get(address) === row.id };
      });
  };
  const list = (scope: BoardScope) => rows(`${where} ${order}`, ...args(scope));
  const get = (project: string, id: string) => rows("project_id=? AND id=?", project, id)[0] ?? null;
  const insert = (scope: BoardScope, input: Draft, sort_order: number, stamp: string) => {
    const id = crypto.randomUUID();
    db.run(
      `INSERT INTO board_views(project_id,extension_id,board_id,id,sort_order,created_at,updated_at,body) VALUES(?,?,?,?,?,?,?,?)`,
      [...args(scope), id, sort_order, stamp, stamp, JSON.stringify(draft(input))],
    );
    return id;
  };
  const update = (project: string, id: string, input: Partial<Draft>) => {
    const prior = get(project, id);
    if (!prior) return null;
    const body = draft(prior);
    db.run("UPDATE board_views SET body=?,updated_at=? WHERE project_id=? AND id=?", [
      JSON.stringify({
        title: input.title ?? body.title,
        settings: input.settings ?? body.settings,
        filter: input.filter ?? body.filter,
        sorts: input.sorts ?? body.sorts,
      }),
      now(),
      project,
      id,
    ]);
    return get(project, id);
  };
  const remove = db.transaction((project: string, id: string, orphan: boolean) => {
    const view = get(project, id);
    if (!view) return null;
    if (!orphan && !db.query(`SELECT 1 FROM board_views WHERE ${where} AND id<>? LIMIT 1`).get(...args(view), id))
      throw new LastBoardViewError();
    const defaultView = view.is_default ? selection.set(view, null) : null;
    db.run("DELETE FROM board_views WHERE project_id=? AND id=?", [project, id]);
    return { view, defaultView };
  });
  return {
    async list(scope) {
      return db.transaction(list)(scope);
    },
    async listProject(project) {
      return db.transaction(() => rows("project_id=?", project))();
    },
    async get(project, id) {
      return db.transaction(get)(project, id);
    },
    async getDefault(scope) {
      return selection.get(scope);
    },
    async listDefaults(project?: string, extension?: string) {
      return selection.list(project, extension);
    },
    async setDefault(scope, id) {
      return db.transaction(() => selection.set(scope, id)).immediate();
    },
    async query(scope, input = {}) {
      const limit = pageLimit(input);
      const address = JSON.stringify(args(scope));
      const after = boardViewBoundary(input.cursor, address);
      const boundary = after ? " AND (sort_order,created_at,id)>(?,?,?)" : "";
      const page = db.transaction(() =>
        rows(
          `${where}${boundary} ${order} LIMIT ?`,
          ...args(scope),
          ...(after ? [after.sortOrder, after.createdAt, after.id] : []),
          limit + 1,
        ),
      )();
      return boardViewPage(page, limit, address);
    },
    async queryOrphaned(project, input, enabled, boards) {
      const address = `orphaned-views:${project}`;
      const limit = pageLimit(input);
      const page = db.transaction(() =>
        rows(
          `project_id=? AND id>? AND extension_id IN(SELECT value FROM json_each(?))
 AND NOT EXISTS(SELECT 1 FROM json_each(?) b WHERE json_extract(b.value,'$[0]')=board_views.project_id
 AND json_extract(b.value,'$[1]') IS board_views.extension_id AND json_extract(b.value,'$[2]')=board_views.board_id)
 ORDER BY id LIMIT ?`,
          project,
          pageBoundary(input.cursor, address) ?? "",
          JSON.stringify(enabled),
          JSON.stringify(boards.map(args)),
          limit + 1,
        ),
      )();
      return queryPage(page, limit, address);
    },
    async initialize(scope, views, index) {
      return db
        .transaction(() => {
          if (db.query(`SELECT 1 FROM board_views WHERE ${where} LIMIT 1`).get(...args(scope))) return [];
          if (!views[index]) throw Error("Missing initial view");
          const stamp = now();
          const ids = views.map((view, i) => insert(scope, view, i, stamp));
          const initial = list(scope);
          selection.set(scope, ids[index]!, stamp);
          return initial;
        })
        .immediate();
    },
    async create(input) {
      return db
        .transaction(() => {
          const rank = db
            .query<{ n: number }, (string | null)[]>(
              `SELECT coalesce(max(sort_order),-1)+1 AS n FROM board_views WHERE ${where}`,
            )
            .get(...args(input))!.n;
          return get(input.project_id, insert(input, input, rank, now()))!;
        })
        .immediate();
    },
    async update(project, id, input) {
      return db.transaction(update).immediate(project, id, input);
    },
    async clean(original, input) {
      return db
        .transaction(() => {
          const row = get(original.project_id, original.id);
          if (
            !row ||
            row.updated_at !== original.updated_at ||
            !isDeepStrictEqual(row.settings, original.settings) ||
            !isDeepStrictEqual(row.filter, original.filter) ||
            !isDeepStrictEqual(row.sorts, original.sorts)
          )
            return null;
          return update(row.project_id, row.id, { settings: input.settings, filter: input.filter, sorts: input.sorts });
        })
        .immediate();
    },
    async remove(project, id) {
      return remove.immediate(project, id, false);
    },
    async removeOrphaned(project, id) {
      return remove.immediate(project, id, true);
    },
    async reorder(scope, ids) {
      return db
        .transaction(() => {
          const saved = new Set(
            db
              .query<{ id: string }, (string | null)[]>(`SELECT id FROM board_views WHERE ${where}`)
              .all(...args(scope))
              .map((row) => row.id),
          );
          if (ids.length !== saved.size || !ids.every((id) => saved.delete(id)))
            throw Error("Order must contain every saved view exactly once");
          const stamp = now();
          const write = db.query("UPDATE board_views SET sort_order=?,updated_at=? WHERE project_id=? AND id=?");
          for (const [rank, id] of ids.entries()) write.run(rank, stamp, scope.project_id, id);
          return list(scope);
        })
        .immediate();
    },
  } satisfies Views;
}
