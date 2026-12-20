import {
  type BoardViewCreate,
  type BoardViewUpdate,
  boardDefaultSyncRow,
  boardViewSyncRow,
  EMPTY_VIEW_FILTER,
  LastBoardViewError,
  type PageQuery,
} from "pst-api-contracts";
import { catalogPage } from "../../services/catalog-page";
import { createBoardViewReader } from "./board-view-reader";
import { createRecordsBoardViewsAdapter } from "./records-board-adapter";
import { type BoardViewsDeps, getBoards, requireBoard, resolveBoardFields } from "./resolve-board";
import { BoardViewError, validateBoardView } from "./view-rules";

const legacyBoards = (deps: BoardViewsDeps, db: NonNullable<BoardViewsDeps["boardViewsService"]>) => {
  const emitView = (row: NonNullable<Awaited<ReturnType<typeof db.get>>>, op: "set" | "delete" = "set") => {
    deps.eventBus.emit("board_views", op, boardViewSyncRow(row));
  };
  const { savedView, summary, listResolved, queryResolved } = createBoardViewReader(deps, db, emitView);
  const getSaved = async (projectId: string, id: string, allowOrphan = false) => {
    const boards = await getBoards(deps, projectId);
    const row = await db.get(projectId, id);
    if (!row) throw new BoardViewError("View not found", 404);
    const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
    if (
      row.extension_id !== null &&
      !snapshot.enabledSources.some((source) => source.installedSource.extension_id === row.extension_id)
    )
      throw new BoardViewError("board is not enabled", 404);
    const board = boards.find(
      (board) => board.scope.extension_id === row.extension_id && board.scope.board_id === row.board_id,
    );
    if (!board && !allowOrphan) throw new BoardViewError("board is not enabled", 404);
    return { row, board };
  };
  return {
    board: async (projectId: string, boardId: string) => summary(await requireBoard(deps, projectId, boardId)),
    get: async (projectId: string, id: string) => {
      const { row, board } = await getSaved(projectId, id);
      const view = (await listResolved(board!)).views.find((view) => view.id === row.id);
      if (!view) throw new BoardViewError("View not found", 404);
      return view;
    },
    queryBoards: async (projectId: string, input: PageQuery = {}) => {
      const page = catalogPage(await getBoards(deps, projectId), `boards:${projectId}`, input);
      return { ...page, items: await Promise.all(page.items.map(summary)) };
    },
    queryOrphaned: async (projectId: string, input: PageQuery = {}) => {
      const boards = await getBoards(deps, projectId);
      const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
      const page = await db.queryOrphaned(
        projectId,
        input,
        snapshot.enabledSources.map((source) => source.installedSource.extension_id),
        boards.map((board) => board.scope),
      );
      return {
        items: page.rows.map((row) => ({
          id: row.id,
          boardId: `${snapshot.enabledSources.find((source) => source.installedSource.extension_id === row.extension_id)!.installedSource.extension_id}.view.${row.board_id}`,
          title: row.title,
          settings: row.settings,
          filter: row.filter,
          sorts: row.sorts.slice(0, 1),
          builtIn: false,
        })),
        nextCursor: page.nextCursor,
      };
    },
    boards: async (projectId: string) => Promise.all((await getBoards(deps, projectId)).map(summary)),
    query: async (projectId: string, boardId: string, input: PageQuery = {}) =>
      queryResolved(await requireBoard(deps, projectId, boardId), input),
    list: async (projectId: string, boardId: string) => listResolved(await requireBoard(deps, projectId, boardId)),
    orphaned: async (projectId: string) => {
      const boards = await getBoards(deps, projectId);
      const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
      return (await db.listProject(projectId)).flatMap((row) => {
        const source = snapshot.enabledSources.find(
          (source) => source.installedSource.extension_id === row.extension_id,
        );
        if (
          !source ||
          boards.some((board) => board.scope.extension_id === row.extension_id && board.scope.board_id === row.board_id)
        )
          return [];
        return [
          {
            id: row.id,
            boardId: `${source.installedSource.extension_id}.view.${row.board_id}`,
            title: row.title,
            settings: row.settings,
            filter: row.filter,
            sorts: row.sorts.slice(0, 1),
            builtIn: false,
          },
        ];
      });
    },
    create: async (projectId: string, boardId: string, input: BoardViewCreate) => {
      const board = await requireBoard(deps, projectId, boardId);
      const current = await listResolved(board);
      const source = input.copyFrom ? current.views.find((view) => view.id === input.copyFrom) : undefined;
      if (input.copyFrom && !source) throw new BoardViewError("View to copy was not found", 404);
      const draft = {
        settings: { ...(source?.settings ?? board.settings), ...input.settings },
        filter: input.filter ?? source?.filter ?? board.body.defaultFilter ?? EMPTY_VIEW_FILTER,
        sorts: input.sorts ?? source?.sorts ?? board.body.defaultSorts ?? [],
      };
      const state = validateBoardView(board.kind, draft, await resolveBoardFields(deps, board), input);
      const row = await db.create({ ...board.scope, title: input.title, ...state });
      emitView(row);
      return savedView(board, row);
    },
    update: async (projectId: string, id: string, input: BoardViewUpdate) => {
      const { row, board } = await getSaved(projectId, id);
      const draft = {
        settings: { ...row.settings, ...input.settings },
        filter: input.filter ?? row.filter,
        sorts: input.sorts ?? row.sorts,
      };
      const state = validateBoardView(board!.kind, draft, await resolveBoardFields(deps, board!), input);
      const updated = await db.update(projectId, id, {
        ...state,
        ...(input.title === undefined ? {} : { title: input.title }),
      });
      if (!updated) throw new BoardViewError("View not found", 404);
      emitView(updated);
      return savedView(board!, updated);
    },
    remove: async (projectId: string, id: string) => {
      const { board } = await getSaved(projectId, id, true);
      const remove = board ? db.remove : db.removeOrphaned;
      const removed = await remove(projectId, id).catch((error) => {
        if (error instanceof LastBoardViewError) throw new BoardViewError(error.message, 409);
        throw error;
      });
      if (removed) {
        emitView(removed.view, "delete");
        if (removed.defaultView)
          deps.eventBus.emit("board_default_views", "delete", boardDefaultSyncRow(removed.defaultView));
      }
      return { deleted: true };
    },
    reorder: async (projectId: string, boardId: string, ids: string[]) => {
      const board = await requireBoard(deps, projectId, boardId);
      await listResolved(board);
      try {
        for (const row of await db.reorder(board.scope, ids)) emitView(row);
      } catch (error) {
        if (error instanceof Error && error.message.includes("every saved view"))
          throw new BoardViewError(error.message);
        throw error;
      }
      return listResolved(board);
    },
    setDefault: async (projectId: string, boardId: string, id: string | null) => {
      const board = await requireBoard(deps, projectId, boardId);
      const current = await listResolved(board);
      if (id !== null && !current.views.some((view) => view.id === id))
        throw new BoardViewError(`View not found. Valid IDs: ${current.views.map((view) => view.id).join(", ")}`);
      const row = await db.setDefault(board.scope, id);
      if (row) deps.eventBus.emit("board_default_views", id === null ? "delete" : "set", boardDefaultSyncRow(row));
      return listResolved(board);
    },
  };
};

export const createBoardViewsService = (deps: BoardViewsDeps) => {
  if (deps.extensionApiMode.storage === "records") {
    if (!deps.recordsService) throw new Error("Records board views require a project manager");
    return createRecordsBoardViewsAdapter(deps, deps.recordsService);
  }
  if (!deps.boardViewsService) throw new Error("Legacy board views require a database");
  return legacyBoards(deps, deps.boardViewsService);
};
