import { isDeepStrictEqual } from "node:util";
import { type SavedViewBoard, type SavedViewDraft, views } from "@pstdio/sdk/extensions";
import type { BoardField, BoardView, BoardViewCreate, BoardViewUpdate, PageQuery } from "pst-api-contracts";
import { boardViewSchema, pageLimit } from "pst-api-contracts";
import type { JsonObject } from "pst-api-contracts/extension-kernel";
import { catalogPage } from "../../services/catalog-page";
import type { RecordsService } from "../../services/records/types";
import { localViewId, nativeView, nativeViews, recordViewAddress } from "./record-view-address";
import { createRecordsBoardIndex } from "./records-board-index";
import { type BoardKind, BoardViewError } from "./view-rules";

export interface RecordsBoard extends SavedViewBoard {
  title: string;
  kind: BoardKind;
  extensionId: string;
  storageKind: string;
  fields: () => Promise<BoardField[]>;
  clean?: (view: BoardView) => Promise<SavedViewDraft | undefined>;
}
export interface RecordsBoardCatalog {
  boards: RecordsBoard[];
  enabledOwners: string[];
}
export interface RecordsBoardViewsInput {
  records: RecordsService;
  catalog: (projectId: string) => Promise<RecordsBoardCatalog>;
  canonicalId?: (projectId: string, boardId: string) => Promise<string>;
}

/** Native UI delegates saved-view storage to the same SDK helper an extension uses. */
export const createRecordsBoardViewsService = (input: RecordsBoardViewsInput) => {
  const index = createRecordsBoardIndex(input.records);
  const ownerRecords = (projectId: string, board: RecordsBoard) =>
    input.records.forOwner({ projectId, ownerId: board.extensionId });
  const api = (projectId: string, board: RecordsBoard) =>
    views(ownerRecords(projectId, board), {
      kind: board.storageKind,
      resolve: () => board,
    });
  const ref = (board: { id: string }) => ({ kind: "view" as const, id: board.id });
  const requireBoard = async (projectId: string, id: string) => {
    const catalog = await input.catalog(projectId);
    const canonical = input.canonicalId ? await input.canonicalId(projectId, id) : id;
    const board = catalog.boards.find(
      (board) => board.id === canonical && catalog.enabledOwners.includes(board.extensionId),
    );
    if (!board) throw new BoardViewError("board is not enabled", 404);
    return board;
  };
  const summary = async (board: RecordsBoard) => ({
    id: board.id,
    title: board.title,
    kind: board.kind,
    extensionId: board.extensionId === "core" ? null : board.extensionId,
    fields: await board.fields(),
  });
  const clean = async (projectId: string, board: RecordsBoard, view: BoardView, observed: string) => {
    const state = await board.clean?.(view);
    if (
      !state ||
      isDeepStrictEqual(state, { title: view.title, settings: view.settings, filter: view.filter, sorts: view.sorts })
    )
      return view;
    const records = ownerRecords(projectId, board);
    const set: JsonObject = {};
    for (const field of ["settings", "filter", "sorts"] as const)
      if (!isDeepStrictEqual(state[field], view[field])) set[`/${field}`] = JSON.parse(JSON.stringify(state[field]));
    if (!Object.keys(set).length) return view;
    const outcome = await records.commit({
      operationId: records.ids.create(),
      conditional: true,
      observed,
      edits: [{ id: view.id, kind: board.storageKind, set }],
    });
    const latest = await api(projectId, board).get(ref(board), view.id);
    if (outcome.state === "refused") {
      const current = await board.clean?.(latest);
      return current ? { ...latest, ...current } : latest;
    }
    return latest;
  };
  const query = async (projectId: string, boardId: string, page: PageQuery = {}) => {
    const board = await requireBoard(projectId, boardId);
    const result = await api(projectId, board).query(ref(board), { limit: pageLimit(page), after: page.cursor });
    return {
      items: await Promise.all(
        result.items.map(async (view) => nativeView(projectId, board, await clean(projectId, board, view, result.at))),
      ),
      nextCursor: result.next,
      defaultViewId: recordViewAddress(projectId, board, result.defaultViewId),
    };
  };
  const list = async (projectId: string, boardId: string) => {
    const board = await requireBoard(projectId, boardId);
    const current = await api(projectId, board).list(ref(board));
    const records = ownerRecords(projectId, board);
    return nativeViews(projectId, board, {
      ...current,
      views: await Promise.all(
        current.views.map(async (view) => {
          const row = await records.get(view.id);
          if (!row) return view;
          const latest = boardViewSchema.parse({ ...row.value, id: row.id, boardId: board.id, builtIn: false });
          return clean(projectId, board, latest, row.at);
        }),
      ),
    });
  };
  return {
    board: async (projectId: string, boardId: string) => summary(await requireBoard(projectId, boardId)),
    boards: async (projectId: string) => {
      const catalog = await input.catalog(projectId);
      return Promise.all(
        catalog.boards.filter((board) => catalog.enabledOwners.includes(board.extensionId)).map(summary),
      );
    },
    queryBoards: async (projectId: string, page: PageQuery = {}) => {
      const catalog = await input.catalog(projectId);
      const result = catalogPage(
        catalog.boards.filter((board) => catalog.enabledOwners.includes(board.extensionId)),
        `boards:${projectId}`,
        page,
      );
      return { ...result, items: await Promise.all(result.items.map(summary)) };
    },
    get: async (projectId: string, id: string) => {
      const found = await index.find(projectId, id, await input.catalog(projectId));
      const board = found.board!;
      return nativeView(projectId, board, await clean(projectId, board, found.view, found.at));
    },
    query,
    list,
    queryOrphaned: async (projectId: string, page: PageQuery = {}) =>
      index.queryOrphaned(projectId, await input.catalog(projectId), page),
    orphaned: async (projectId: string) => {
      const catalog = await input.catalog(projectId);
      const items: BoardView[] = [];
      let cursor: string | undefined;
      do {
        const page = await index.queryOrphaned(projectId, catalog, { limit: 200, cursor });
        items.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor);
      return items;
    },
    create: async (projectId: string, boardId: string, sent: BoardViewCreate) => {
      const board = await requireBoard(projectId, boardId);
      const create = {
        ...sent,
        copyFrom: sent.copyFrom ? localViewId(projectId, board, sent.copyFrom, 404) : undefined,
      };
      return nativeView(projectId, board, await api(projectId, board).create(ref(board), create));
    },
    update: async (projectId: string, id: string, sent: BoardViewUpdate) => {
      const { board, view } = await index.find(projectId, id, await input.catalog(projectId));
      return nativeView(projectId, board!, await api(projectId, board!).update(ref(board!), view.id, sent));
    },
    remove: async (projectId: string, id: string) => {
      const found = await index.find(projectId, id, await input.catalog(projectId), true);
      if (found.board) return api(projectId, found.board).remove(ref(found.board), found.view.id);
      const helper = views(input.records.forOwner({ projectId, ownerId: found.ownerId }), {
        kind: found.kind,
        resolve: () => ({ id: found.view.boardId, initialViews: [] }),
      });
      return helper.removeOrphaned(ref({ id: found.view.boardId }), found.view.id);
    },
    reorder: async (projectId: string, boardId: string, ids: string[]) => {
      const board = await requireBoard(projectId, boardId);
      return nativeViews(
        projectId,
        board,
        await api(projectId, board).reorder(
          ref(board),
          ids.map((id) => localViewId(projectId, board, id)),
        ),
      );
    },
    setDefault: async (projectId: string, boardId: string, id: string | null) => {
      const board = await requireBoard(projectId, boardId);
      return nativeViews(
        projectId,
        board,
        await api(projectId, board).setDefault(ref(board), id === null ? null : localViewId(projectId, board, id)),
      );
    },
  };
};
