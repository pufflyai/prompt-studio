import type { RecordCommit, Records, ViewRef } from "pstdio-api-contracts/extension-kernel";
import { SavedViewError, type SavedViewsOptions, savedView, savedViewSettingsId } from "./saved-view-records";

export const createRemoveOrphanedView =
  (records: Records, options: SavedViewsOptions, commit: (input: RecordCommit) => Promise<void>) =>
  async (ref: ViewRef, id: string) => {
    const board = await options.resolve(ref);
    const row = await records.get(id);
    if (!row || row.kind !== options.kind) throw new SavedViewError("View not found.", 404);
    savedView(row, board.id);
    const stateId = savedViewSettingsId(board.id, options.kind);
    const state = await records.get(stateId);
    if (!state || state.kind !== options.kind) throw new SavedViewError("Saved-view settings unavailable.", 409);
    const remaining = await records.query({
      kind: options.kind,
      where: { boardId: board.id, type: "view" },
      orderBy: "position",
      limit: 2,
    });
    const replacement = remaining.rows.find((record) => record.id !== id);
    const operationId = records.ids.create();
    await commit({
      operationId,
      conditional: true,
      observed: row.at,
      edits: [
        { id, kind: options.kind, delete: true },
        {
          id: stateId,
          kind: options.kind,
          set: {
            "/empty": !replacement,
            "/membership": operationId,
            "/defaultViewId": state.value.defaultViewId === id ? (replacement?.id ?? null) : state.value.defaultViewId!,
          },
        },
      ],
    });
    return { deleted: true };
  };
