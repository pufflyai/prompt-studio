import { type BoardView, boardViewCreateSchema, boardViewUpdateSchema } from "pst-api-contracts";
import type {
  BoardViews,
  ExtensionViewsApi,
  RecordCommit,
  RecordEdit,
  Records,
  ViewRef,
} from "pst-api-contracts/extension-kernel";
import { createRemoveOrphanedView } from "./orphaned-saved-view";
import {
  asViewJson,
  mergeSavedView,
  parseSavedView,
  type SavedViewBoard,
  SavedViewError,
  type SavedViewsOptions,
  savedView,
  savedViewPurpose,
  savedViewSettingsId,
  viewIdentity,
  viewPatch,
} from "./saved-view-records";

export type { SavedViewBoard, SavedViewDraft, SavedViewsOptions } from "./saved-view-records";
export { SavedViewError, savedViewPurpose, savedViewSettingsId, savedViewsKind } from "./saved-view-records";

export type SavedViewsApi = ExtensionViewsApi & {
  get: (board: ViewRef, id: string) => Promise<BoardView>;
  query: (
    board: ViewRef,
    input?: { limit?: number; after?: string },
  ) => Promise<{ items: BoardView[]; next: string | null; at: string; defaultViewId: string }>;
  /** The host uses this after the board declaration disappears; its owner must remain enabled. */
  removeOrphaned: (board: ViewRef, id: string) => Promise<{ deleted: boolean }>;
};

const readSettings = async (records: Records, kind: string, stateId: string, board: SavedViewBoard) => {
  const state = await records.get(stateId);
  if (!state || state.kind !== kind || state.value.type !== "settings" || state.value.boardId !== board.id)
    throw new SavedViewError("The board's saved-view settings are unavailable.", 409);
  return state;
};

const pageDefault = async (
  records: Records,
  kind: string,
  board: SavedViewBoard,
  selected: unknown,
  items: BoardView[],
  after?: string,
) => {
  if (typeof selected === "string") {
    if (items.some((item) => item.id === selected)) return selected;
    const row = await records.get(selected);
    if (
      row?.kind === kind &&
      row.value.type === "view" &&
      row.value.boardId === board.id &&
      row.value.purpose === savedViewPurpose
    )
      return selected;
  }
  const first = after
    ? (
        await records.query({
          kind,
          where: { boardId: board.id, type: "view" },
          orderBy: "position",
          limit: 1,
        })
      ).rows[0]
    : items[0];
  if (!first) throw new SavedViewError("The board has no saved views.", 409);
  return first.id;
};

/** Saved views belong to the board's extension and use its ordinary Records capability. */
export const views = (records: Records, options: SavedViewsOptions) => {
  const commit = async (input: RecordCommit) => {
    const outcome = await records.commit(input);
    if (outcome.state === "refused") throw new SavedViewError("The saved views changed. Read them again.", 409);
  };
  const initialize = async (board: SavedViewBoard) => {
    const stateId = savedViewSettingsId(board.id, options.kind);
    const previous = await records.get(stateId);
    if (previous && previous.value.empty !== true) return stateId;
    const ids = viewIdentity(previous ? `${board.id}:${previous.value.membership}` : board.id, options.kind);
    if (!board.initialViews.length) throw new SavedViewError("The board must declare an initial saved view.");
    const edits: RecordEdit[] = board.initialViews.map((view, index) => ({
      id: ids.id(`view:${view.id}`),
      kind: options.kind,
      replace: asViewJson({
        purpose: savedViewPurpose,
        type: "view",
        boardId: board.id,
        title: view.title,
        settings: view.settings,
        filter: view.filter,
        sorts: view.sorts,
        position: ids.position(index, view.id),
      }),
    }));
    const initial = board.initialViews.find((view) => view.id === board.defaultViewId) ?? board.initialViews[0]!;
    edits.push({
      id: stateId,
      kind: options.kind,
      replace: {
        purpose: savedViewPurpose,
        type: "settings",
        boardId: board.id,
        defaultViewId: ids.id(`view:${initial.id}`),
        membership: "initial",
        empty: false,
      },
    });
    const outcome = await records.commit({
      operationId: ids.id("initialize"),
      conditional: true,
      observed: previous?.at,
      edits,
    });
    const initialized = await records.get(stateId);
    if (outcome.state === "refused" && (!initialized || initialized.value.empty === true))
      throw new SavedViewError("The board's saved views could not be initialized.", 409);
    return stateId;
  };
  const snapshot = async (ref: ViewRef) => {
    const board = await options.resolve(ref);
    const stateId = await initialize(board);
    const rows: Awaited<ReturnType<Records["query"]>>["rows"] = [];
    let after: string | undefined;
    let at = "";
    do {
      const page = await records.query({
        kind: options.kind,
        where: { boardId: board.id, type: "view" },
        orderBy: "position",
        limit: 100,
        after,
      });
      at ||= page.at;
      rows.push(...page.rows);
      after = page.next ?? undefined;
    } while (after);
    const state = await readSettings(records, options.kind, stateId, board);
    const entries = rows.map((row) => ({ record: row, view: savedView(row, board.id) }));
    if (!entries.length) throw new SavedViewError("The board has no saved views.", 409);
    const selected = state.value.defaultViewId;
    const defaultViewId = entries.find(({ view }) => view.id === selected)?.view.id ?? entries[0]!.view.id;
    return { board, stateId, entries, defaultViewId, at };
  };
  const result = (current: Awaited<ReturnType<typeof snapshot>>) =>
    ({
      views: current.entries.map(({ view }) => view),
      defaultViewId: current.defaultViewId,
    }) satisfies BoardViews;
  const find = (current: Awaited<ReturnType<typeof snapshot>>, id: string) => {
    const row = current.entries.find(({ view }) => view.id === id);
    if (!row) throw new SavedViewError("View not found.", 404);
    return row;
  };
  return {
    removeOrphaned: createRemoveOrphanedView(records, options, commit),
    get: async (ref, id) => {
      const board = await options.resolve(ref);
      const record = await records.get(id);
      if (!record || record.kind !== options.kind) throw new SavedViewError("View not found.", 404);
      return savedView(record, board.id);
    },
    query: async (ref, input = {}) => {
      const board = await options.resolve(ref);
      const stateId = await initialize(board);
      const page = await records.query({
        kind: options.kind,
        where: { boardId: board.id, type: "view" },
        orderBy: "position",
        limit: input.limit ?? 100,
        after: input.after,
      });
      const items = page.rows.map((row) => savedView(row, board.id));
      const state = await readSettings(records, options.kind, stateId, board);
      const defaultViewId = await pageDefault(
        records,
        options.kind,
        board,
        state.value.defaultViewId,
        items,
        input.after,
      );
      return { items, next: page.next, at: page.at, defaultViewId };
    },
    list: async (board) => result(await snapshot(board)),
    create: async (board, input) => {
      const sent = parseSavedView(boardViewCreateSchema, input);
      const current = await snapshot(board);
      const base = find(current, sent.copyFrom ?? current.defaultViewId);
      const id = records.ids.create();
      const view = await mergeSavedView(current.board, { ...base.view, id }, sent);
      const operationId = records.ids.create();
      await commit({
        operationId,
        edits: [
          {
            id,
            kind: options.kind,
            replace: asViewJson({
              purpose: savedViewPurpose,
              type: "view",
              boardId: current.board.id,
              title: view.title,
              settings: view.settings,
              filter: view.filter,
              sorts: view.sorts,
              position: records.positions.between(String(current.entries.at(-1)!.record.value.position), null),
            }),
          },
          { id: current.stateId, kind: options.kind, set: { "/membership": operationId } },
        ],
      });
      return savedView((await records.get(id))!, current.board.id);
    },
    update: async (board, id, input) => {
      const sent = parseSavedView(boardViewUpdateSchema, input);
      const current = await snapshot(board);
      const previous = find(current, id);
      const next = await mergeSavedView(current.board, previous.view, sent);
      await commit({
        operationId: records.ids.create(),
        edits: [{ id, kind: options.kind, set: viewPatch(next, sent) }],
      });
      return savedView((await records.get(id))!, current.board.id);
    },
    remove: async (board, id) => {
      const current = await snapshot(board);
      find(current, id);
      if (current.entries.length === 1) throw new SavedViewError("Cannot delete the last saved view.", 409);
      const operationId = records.ids.create();
      const nextDefault =
        current.defaultViewId === id
          ? current.entries.find(({ view }) => view.id !== id)!.view.id
          : current.defaultViewId;
      await commit({
        operationId,
        conditional: true,
        observed: current.at,
        edits: [
          { id, kind: options.kind, delete: true },
          {
            id: current.stateId,
            kind: options.kind,
            set: {
              "/membership": operationId,
              "/defaultViewId": nextDefault,
            },
          },
        ],
      });
      return { deleted: true };
    },
    reorder: async (board, ids) => {
      const current = await snapshot(board);
      if (
        ids.length !== current.entries.length ||
        new Set(ids).size !== ids.length ||
        ids.some((id) => !current.entries.some(({ view }) => view.id === id))
      )
        throw new SavedViewError("Include every saved view exactly once.");
      let before: string | null = null;
      const edits: RecordEdit[] = ids.map((id) => {
        before = records.positions.between(before, null);
        return { id, kind: options.kind, set: { "/position": before } };
      });
      const operationId = records.ids.create();
      edits.push({ id: current.stateId, kind: options.kind, set: { "/membership": operationId } });
      await commit({ operationId, conditional: true, observed: current.at, edits });
      return result(await snapshot(board));
    },
    setDefault: async (board, id) => {
      const current = await snapshot(board);
      if (id !== null && !current.entries.some(({ view }) => view.id === id))
        throw new SavedViewError("View not found.");
      await commit({
        operationId: records.ids.create(),
        edits: [{ id: current.stateId, kind: options.kind, set: { "/defaultViewId": id } }],
      });
      return result(await snapshot(board));
    },
  } satisfies SavedViewsApi;
};
