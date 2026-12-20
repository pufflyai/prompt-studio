import type { BoardView } from "pstdio-api-contracts";
import { canonicalRuntimeId } from "pstdio-extensions";
import type { RecordsService } from "../../services/records/types";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { createRecordsBoardViewsService, type RecordsBoard } from "./records-board-views";
import { getBoards, resolveBoardFields } from "./resolve-board";
import { cleanBoardView } from "./view-cleanup";
import { validateBoardView } from "./view-rules";

/** Only the native Workspaces board belongs to core. Extensions declare their own kinds. */
export const createRecordsBoardViewsAdapter = (deps: ExtensionsRouteDeps, records: RecordsService) =>
  createRecordsBoardViewsService({
    records,
    canonicalId: async (projectId, id) =>
      canonicalRuntimeId((await deps.extensionRuntimeCatalog.get(projectId)).runtime, id),
    catalog: async (projectId) => {
      const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
      const boards = (await getBoards(deps, projectId)).flatMap((board): RecordsBoard[] => {
        const storageKind = board.extensionId === null ? "view" : "views" in board.body && board.body.views?.kind;
        if (!storageKind) return [];
        let fields: ReturnType<typeof resolveBoardFields> | undefined;
        const getFields = () => (fields ??= resolveBoardFields(deps, board));
        return [
          {
            id: board.id,
            title: board.title,
            kind: board.kind,
            extensionId: board.extensionId ?? "core",
            storageKind,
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
        enabledOwners: ["core", ...snapshot.enabledSources.map((source) => source.installedSource.extension_id)],
      };
    },
  });
