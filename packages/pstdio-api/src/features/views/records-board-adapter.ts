import type { BoardView } from "pstdio-api-contracts";
import { canonicalRuntimeId } from "pstdio-extensions";
import type { RecordsService } from "../../services/records/types";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { createRecordsBoardViewsService, type RecordsBoard } from "./records-board-views";
import { getBoards, resolveBoardFields } from "./resolve-board";
import { cleanBoardView } from "./view-cleanup";
import { validateBoardView } from "./view-rules";

/** Metadata identifies the extension's declared storage kind; core adds no board persistence. */
export const createRecordsBoardViewsAdapter = (deps: ExtensionsRouteDeps, records: RecordsService) =>
  createRecordsBoardViewsService({
    records,
    canonicalId: async (projectId, id) =>
      canonicalRuntimeId((await deps.extensionRuntimeCatalog.get(projectId)).runtime, id),
    catalog: async (projectId) => {
      const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
      const boards = (await getBoards(deps, projectId)).flatMap((board): RecordsBoard[] => {
        if (!board.extensionId || !("views" in board.body) || !board.body.views) return [];
        let fields: ReturnType<typeof resolveBoardFields> | undefined;
        const getFields = () => (fields ??= resolveBoardFields(deps, board));
        return [
          {
            id: board.id,
            title: board.title,
            kind: board.kind,
            extensionId: board.extensionId,
            storageKind: board.body.views.kind,
            initialViews: board.startingViews,
            defaultViewId: board.body.defaultActiveViewId,
            fields: getFields,
            validate: async (draft, sent) => ({
              ...draft,
              ...validateBoardView(board.kind, draft, await getFields(), sent),
            }),
            clean: async (view: BoardView) => {
              const current = await getFields().catch(() => undefined);
              if (!current) return undefined;
              return { title: view.title, ...cleanBoardView(board, view, current) };
            },
          },
        ];
      });
      return {
        boards,
        enabledOwners: snapshot.enabledSources.map((source) => source.installedSource.extension_id),
      };
    },
  });
