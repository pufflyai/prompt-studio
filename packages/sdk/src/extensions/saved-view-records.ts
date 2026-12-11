import {
  type BoardView,
  type BoardViewUpdate,
  boardViewSchema,
  createStorageMigration,
  dataTableRendererSettingsSchema,
  kanbanViewSettingsSchema,
} from "pstdio-api-contracts";
import type { JsonObject, RecordKindDeclaration, RecordView, ViewRef } from "pstdio-api-contracts/extension-kernel";
import type { z } from "zod";

export const savedViewsKind = {
  indexes: [
    { equality: ["boardId", "type"], orderBy: ["position"] },
    { equality: ["purpose", "type"], orderBy: ["boardId"] },
  ],
} as const satisfies RecordKindDeclaration;

export const savedViewPurpose = "pstdio.saved-views/v1";

export type SavedViewDraft = Pick<BoardView, "title" | "settings" | "filter" | "sorts">;

export interface SavedViewBoard {
  /** Canonical native view ID, e.g. "pstdio.planner.view.tickets", shared with body.views.kind. */
  id: string;
  initialViews: readonly (SavedViewDraft & { id: string })[];
  defaultViewId?: string;
  /** A native host can apply its declared field validation through the same helper. */
  validate?: (draft: SavedViewDraft, sent: BoardViewUpdate) => SavedViewDraft | Promise<SavedViewDraft>;
}

export interface SavedViewsOptions {
  kind: string;
  resolve: (board: ViewRef) => SavedViewBoard | Promise<SavedViewBoard>;
}

export class SavedViewError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 409 = 400,
  ) {
    super(message);
    this.name = "SavedViewError";
  }
}

export const parseSavedView = <T>(schema: z.ZodType<T>, value: unknown) => {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new SavedViewError(parsed.error.issues[0]?.message ?? "Invalid saved view.");
  return parsed.data;
};

export const viewIdentity = (board: string, kind: string) => createStorageMigration(["saved-views", kind, board]);

/** Host snapshot readers use the same stable settings identity as the helper. */
export const savedViewSettingsId = (board: string, kind: string) => viewIdentity(board, kind).id("settings");

export const asViewJson = (value: object) => JSON.parse(JSON.stringify(value)) as JsonObject;

export const savedView = (record: RecordView, board: string) => {
  if (
    record.value.purpose !== savedViewPurpose ||
    record.value.type !== "view" ||
    record.value.boardId !== board ||
    typeof record.value.position !== "string"
  )
    throw new SavedViewError("The saved view does not belong to this board.", 404);
  return parseSavedView(boardViewSchema, {
    ...record.value,
    id: record.id,
    boardId: board,
    builtIn: false,
  });
};

export const mergeSavedView = async (board: SavedViewBoard, current: BoardView, sent: BoardViewUpdate) => {
  const settings = { ...current.settings };
  if (sent.settings) {
    const parsed =
      "viewMode" in current.settings
        ? parseSavedView(kanbanViewSettingsSchema.partial().strict(), sent.settings)
        : parseSavedView(dataTableRendererSettingsSchema.partial().strict(), sent.settings);
    Object.assign(settings, parsed);
  }
  const draft: SavedViewDraft = {
    title: sent.title ?? current.title,
    settings,
    filter: sent.filter ?? current.filter,
    sorts: sent.sorts ?? current.sorts,
  };
  const validated = board.validate ? await board.validate(draft, sent) : draft;
  return parseSavedView(boardViewSchema, { ...validated, id: current.id, boardId: board.id, builtIn: false });
};

export const viewPatch = (next: BoardView, sent: BoardViewUpdate) => {
  const set: Record<string, unknown> = {};
  if (sent.title !== undefined) set["/title"] = next.title;
  if (sent.filter !== undefined) set["/filter"] = next.filter;
  if (sent.sorts !== undefined) set["/sorts"] = next.sorts;
  for (const key of Object.keys(sent.settings ?? {})) {
    const pointer = key.replaceAll("~", "~0").replaceAll("/", "~1");
    set[`/settings/${pointer}`] = (next.settings as unknown as Record<string, unknown>)[key];
  }
  return asViewJson(set);
};
