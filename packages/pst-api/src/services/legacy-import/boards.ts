import { isDeepStrictEqual } from "node:util";
import { savedViewPurpose, savedViewSettingsId, savedViewsKind } from "@pstdio/sdk/extensions";
import { boardViewSchema, createStorageMigration, WORKSPACES_COLLECTION_ID } from "pstdio-api-contracts";
import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import type { RecordKindDeclarations } from "pstdio-api-contracts/extension-kernel";
import type { LegacyRecordSource } from "pstdio-db";
import { checkLimits, emptyRecord, flatten, type JsonObject, type Store } from "pstdio-records";
import { kindName, recordId } from "../records/identity";
import { recordKindDeclarations } from "../records/kind-declarations";

export type Boards = Awaited<ReturnType<LegacyRecordSource["boards"]>>;
const storage = (owner: string, kinds: RecordKindDeclarations = {}) => {
  const matches = Object.entries(kinds).filter(([, decl]) =>
    savedViewsKind.indexes.every((expected) =>
      decl.indexes?.some(
        (index) =>
          isDeepStrictEqual(index.equality, expected.equality) && isDeepStrictEqual(index.orderBy, expected.orderBy),
      ),
    ),
  );
  if (matches.length > 1 || (!matches.length && Object.hasOwn(kinds, "view")))
    throw new Error("Ambiguous legacy saved-view kind");
  const [kind, definition] = matches[0] ?? (["view", savedViewsKind] as const);
  return {
    owner,
    kind,
    fullKind: kindName(owner, kind),
    schema: recordKindDeclarations(owner, { [kind]: definition }),
  };
};

export const boardPlan = (groups: Boards, declarations: Map<string, RecordKindDeclarations>) => {
  const seen = new Set<string>();
  return groups.map((group) => {
    const { extensionId, board } = group;
    const owner = extensionId === null ? "core" : canonicalExtensionId(extensionId);
    if (!board || (extensionId === null ? board !== WORKSPACES_COLLECTION_ID : owner === "core"))
      throw new Error("Unresolved legacy board owner");
    const boardId = extensionId === null ? board : `${owner}.view.${board}`;
    if (seen.has(boardId)) throw new Error("Colliding legacy board owners");
    seen.add(boardId);
    return { group, boardId, ...storage(owner, declarations.get(owner)) };
  });
};

type Board = ReturnType<typeof boardPlan>[number];
const item = (board: Board, id: string, value: JsonObject) => {
  const record = emptyRecord(recordId(board.owner, id), board.fullKind);
  record.val = { purpose: savedViewPurpose, boardId: board.boardId, ...value };
  for (const path of Object.keys(flatten(record.val))) record.stamps[path] = [0, "legacy"];
  checkLimits([record]);
  return record;
};

export async function* boardPages(store: Store, source: LegacyRecordSource, boards: Board[]) {
  for (const board of boards) {
    const { group, boardId, kind, schema } = board;
    store.registerKinds(schema);
    const ids = createStorageMigration(["saved-views", kind, boardId]);
    let index = 0;
    let selected = false;
    let defaultViewId = group.selected;
    for await (const rows of source.viewPages(group)) {
      yield rows.map((row) => {
        boardViewSchema.parse({ ...row, boardId, builtIn: false });
        const { id, ...value } = row;
        defaultViewId ??= id;
        if (defaultViewId === id) selected = true;
        return item(board, id, { ...(value as JsonObject), type: "view", position: ids.position(index++, id) });
      });
    }
    if (!selected || index !== group.count) throw new Error("Legacy board membership mismatch");
    yield [
      item(board, savedViewSettingsId(boardId, kind), {
        type: "settings",
        defaultViewId,
        membership: "initial",
        empty: false,
      }),
    ];
  }
}
