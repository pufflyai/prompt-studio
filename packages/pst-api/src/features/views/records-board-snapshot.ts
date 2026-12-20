import { savedViewPurpose, savedViewSettingsId } from "@pstdio/sdk/extensions";
import { type BoardView, boardViewSchema, WORKSPACES_COLLECTION_ID } from "pstdio-api-contracts";
import type { RecordView } from "pstdio-api-contracts/extension-kernel";
import { apiLogger } from "../../lib/logger";
import type { RecordsService } from "../../services/records/types";
import { recordViewAddress } from "./record-view-address";

export type SavedViewSource = Awaited<ReturnType<RecordsService["projectKinds"]>>[number] & { projectId: string };

/** Page one declared kind; no extension code or unrelated record collection is loaded. */
export const readRecordsBoardSnapshot = async (records: RecordsService, source: SavedViewSource) => {
  const { projectId, ownerId, kind } = source;
  const owner = { extensionId: ownerId, storageKind: kind };
  const bound = records.forOwner({ projectId, ownerId });
  const settings = new Map<string, string | undefined>();
  const boards = new Map<string, { view: BoardView; position: string }[]>();
  const native = ownerId === "core";
  const localBoard = (id: string) =>
    native
      ? kind === "view" && id === WORKSPACES_COLLECTION_ID
      : id.startsWith(`${ownerId}.view.`) && id.length > ownerId.length + 6;
  const accept = (row: RecordView, type: "settings" | "view") => {
    const boardId = row.value.boardId;
    if (typeof boardId !== "string" || !localBoard(boardId)) return;
    if (type === "settings") {
      if (row.id === savedViewSettingsId(boardId, kind))
        settings.set(boardId, typeof row.value.defaultViewId === "string" ? row.value.defaultViewId : undefined);
      return;
    }
    const parsed = boardViewSchema.safeParse({ ...row.value, id: row.id, builtIn: false });
    if (!parsed.success || typeof row.value.position !== "string") {
      apiLogger.warn(
        { event: "views.invalid_record", project_id: projectId, extension_id: ownerId, kind },
        "An invalid extension saved-view record was omitted from the native snapshot",
      );
      return;
    }
    const entries = boards.get(boardId) ?? [];
    entries.push({ view: parsed.data, position: row.value.position });
    boards.set(boardId, entries);
  };
  for (const type of ["settings", "view"] as const) {
    let after: string | undefined;
    do {
      const page = await bound.query({
        kind,
        where: { purpose: savedViewPurpose, type },
        orderBy: "boardId",
        limit: 200,
        after,
      });
      for (const row of page.rows) accept(row, type);
      after = page.next ?? undefined;
    } while (after);
  }
  const scopes = [...boards].map(([boardId, entries]) => {
    entries.sort(
      (a, b) =>
        Buffer.compare(Buffer.from(a.position), Buffer.from(b.position)) ||
        Buffer.compare(Buffer.from(a.view.id), Buffer.from(b.view.id)),
    );
    const common = {
      project_id: projectId,
      extension_instance_id: native ? null : ownerId,
      board_id: native ? boardId : boardId.slice(ownerId.length + 6),
      ...(!native && { storage_kind: kind }),
    };
    const selected = settings.get(boardId);
    const chosen = entries.find(({ view }) => view.id === selected) ?? entries[0]!;
    return {
      views: entries.map(({ view }, sort_order) => ({
        ...common,
        id: recordViewAddress(projectId, owner, view.id),
        title: view.title,
        settings: view.settings,
        filter: view.filter,
        sorts: view.sorts,
        sort_order,
      })),
      defaultView: {
        ...common,
        id: JSON.stringify([projectId, ownerId, kind, common.board_id]),
        default_view_id: recordViewAddress(projectId, owner, chosen.view.id),
      },
    };
  });
  return {
    board_views: scopes.flatMap((scope) => scope.views),
    board_default_views: scopes.map((scope) => scope.defaultView),
  };
};
