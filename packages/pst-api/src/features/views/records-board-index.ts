import { savedViewPurpose } from "@pstdio/sdk/extensions";
import { type BoardView, boardViewSchema, type PageQuery, pageLimit } from "pst-api-contracts";
import type { RecordView } from "pst-api-contracts/extension-kernel";
import { requestHash } from "../../services/records/identity";
import type { RecordsService } from "../../services/records/types";
import { nativeView, parseRecordViewAddress } from "./record-view-address";
import type { RecordsBoardCatalog } from "./records-board-views";
import { BoardViewError } from "./view-rules";

export const isSavedViewIndex = (fields: readonly string[]) => fields.join("\0") === "purpose\0type\0boardId";
const savedView = (row: RecordView) => {
  if (row.value.purpose !== savedViewPurpose || row.value.type !== "view") return undefined;
  return boardViewSchema.parse({ ...row.value, id: row.id, builtIn: false });
};

const readOrphanCursor = (
  encoded: string | undefined,
  scope: string,
  count: number,
): { index: number; after?: string } => {
  if (!encoded) return { index: 0 };
  let cursor: unknown;
  try {
    cursor = JSON.parse(Buffer.from(encoded, "base64url").toString());
  } catch {
    throw new BoardViewError("Invalid orphaned-view cursor");
  }
  if (
    !Array.isArray(cursor) ||
    cursor.length !== 4 ||
    cursor[0] !== 1 ||
    cursor[1] !== scope ||
    !Number.isSafeInteger(cursor[2]) ||
    cursor[2] < 0 ||
    cursor[2] >= count ||
    (cursor[3] !== null && typeof cursor[3] !== "string")
  )
    throw new BoardViewError("Orphaned-view cursor belongs to another catalog");
  return { index: cursor[2], after: cursor[3] ?? undefined };
};

/** Registry enumeration reads schema metadata; item reads remain owner-scoped and indexed. */
export const createRecordsBoardIndex = (records: RecordsService) => {
  const sources = async (projectId: string, catalog: RecordsBoardCatalog) => {
    const owners = [...new Set(catalog.enabledOwners)].sort();
    return (
      await Promise.all(
        owners.map(async (ownerId) => {
          const kinds = await records.registeredKinds({ projectId, ownerId });
          return kinds.filter((kind) => kind.indexes.some(isSavedViewIndex)).map(({ kind }) => ({ ownerId, kind }));
        }),
      )
    )
      .flat()
      .sort((a, b) => `${a.ownerId}/${a.kind}`.localeCompare(`${b.ownerId}/${b.kind}`));
  };
  return {
    async find(projectId: string, id: string, catalog: RecordsBoardCatalog, allowOrphan = false) {
      const { ownerId, kind, id: localId } = parseRecordViewAddress(projectId, id);
      if (!catalog.enabledOwners.includes(ownerId)) throw new BoardViewError("View not found", 404);
      const kinds = await records.registeredKinds({ projectId, ownerId });
      if (!kinds.some((definition) => definition.kind === kind && definition.indexes.some(isSavedViewIndex)))
        throw new BoardViewError("View not found", 404);
      const row = await records.forOwner({ projectId, ownerId }).get(localId);
      const view = row && row.kind === kind ? savedView(row) : undefined;
      if (!row || !view) throw new BoardViewError("View not found", 404);
      const board = catalog.boards.find(
        (board) => board.extensionId === ownerId && board.storageKind === kind && board.id === view.boardId,
      );
      if (!board && !allowOrphan) throw new BoardViewError("View not found", 404);
      return { view, at: row.at, board, ownerId, kind };
    },
    async queryOrphaned(projectId: string, catalog: RecordsBoardCatalog, input: PageQuery = {}) {
      const kinds = await sources(projectId, catalog);
      const active = catalog.boards.map((board) => [board.extensionId, board.storageKind, board.id]);
      const scope = requestHash(["orphaned-views", projectId, kinds, active.sort()]);
      let { index, after } = readOrphanCursor(input.cursor, scope, kinds.length);
      const items: BoardView[] = [];
      let remaining = pageLimit(input);
      while (remaining > 0 && index < kinds.length) {
        const source = kinds[index]!;
        const page = await records.forOwner({ projectId, ownerId: source.ownerId }).query({
          kind: source.kind,
          where: { purpose: savedViewPurpose, type: "view" },
          orderBy: "boardId",
          limit: remaining,
          after,
        });
        for (const row of page.rows) {
          const view = savedView(row);
          if (
            !view ||
            catalog.boards.some(
              (board) =>
                board.extensionId === source.ownerId && board.storageKind === source.kind && board.id === view.boardId,
            )
          )
            continue;
          items.push(nativeView(projectId, { extensionId: source.ownerId, storageKind: source.kind }, view));
        }
        // A seek belongs to exactly one owner and kind. Bound the total work
        // across sources, including active views and empty kinds.
        after = page.next ?? undefined;
        if (after) break;
        remaining -= Math.max(1, page.rows.length);
        index++;
      }
      const nextCursor =
        index < kinds.length
          ? Buffer.from(JSON.stringify([1, scope, index, after ?? null])).toString("base64url")
          : null;
      return { items, nextCursor };
    },
  };
};
