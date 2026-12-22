import { z } from "@hono/zod-openapi";
import {
  type BoardField,
  type BoardView,
  boardFieldSchema,
  dataTableBuiltInViews,
  EMPTY_VIEW_FILTER,
  extensionDataTableRendererRecordSchema,
  extensionKanbanRendererRecordSchema,
  kanbanBuiltInViews,
} from "pst-api-contracts";
import { historicalExtensionId } from "pst-api-contracts/extension-host";
import {
  type DataTableRendererQueryParams,
  type KanbanRendererQueryParams,
  type Localizable,
  resolveDataTableFieldKind,
  VIEW_FILTER_CONDITIONS,
  type ViewFieldKind,
} from "pst-api-contracts/extension-kernel";
import { createWorkbenchExtensionMetadata, text } from "pst-extensions/workbench";
import type { RouteDeps } from "../deps";
import type { ExtensionsRouteDeps } from "../extensions/deps";
import { executeProjectExtensionCommand } from "../extensions/execute-project-extension-command";
import { resolveEnabledSourceForRecord } from "../extensions/project-extension-runtime-snapshot";
import { nativeWorkspaceBoard, nativeWorkspaceFields } from "./native-boards";
import { BoardViewError } from "./view-rules";

export type BoardViewsDeps = ExtensionsRouteDeps & Pick<RouteDeps, "boardViewsService">;
type DeclaredView = Omit<BoardView, "boardId" | "title" | "builtIn"> & { title: Localizable<string> };

const localized = <TSettings>(boardId: string, declared: { settings: TSettings; views: DeclaredView[] }) => ({
  settings: declared.settings,
  startingViews: declared.views.map(({ id, title, settings, filter, sorts }) => ({
    id,
    boardId,
    title: text(title, id),
    settings,
    filter,
    sorts,
    builtIn: true,
  })),
});

export const getBoards = async (deps: BoardViewsDeps, projectId: string) => {
  const snapshot = await deps.extensionRuntimeCatalog.get(projectId);
  const { runtime, enabledSources } = snapshot;
  const metadata = createWorkbenchExtensionMetadata({ runtime });
  // Preserve the public board ID and installed storage key even after the last view disappears.
  const collections = new Map(
    (runtime.collections ?? []).map((c) => [`${c.extensionId}.view.${c.localId}`, c] as const),
  );
  const sourceFor = (sourcePath: string) =>
    resolveEnabledSourceForRecord(sourcePath, enabledSources, runtime.extensions);
  const extensions = metadata.views.flatMap((view) => {
    if (view.body.kind !== "kanban" && view.body.kind !== "dataTable" && view.body.kind !== "resourceList") return [];
    const record = runtime.views.find((item) => item.id === view.id)!;
    const source = sourceFor(record.sourcePath);
    if (!source) return [];
    const id = `${view.extensionId}.view.${view.localId}` as const;
    const collection = collections.get(id);
    collections.delete(id);
    const body = {
      ...view.body,
      ...(collection?.defaultQuery?.filter && { defaultFilter: collection.defaultQuery.filter }),
      ...(collection?.defaultQuery?.sorts && { defaultSorts: collection.defaultQuery.sorts }),
    };
    const board =
      body.kind === "dataTable"
        ? { kind: body.kind, body, ...localized(id, dataTableBuiltInViews(body)) }
        : { kind: body.kind, body, ...localized(id, kanbanBuiltInViews(body)) };
    if (collection?.defaultQuery) {
      board.startingViews.forEach((start, i) => {
        const raw = record.contribution.body;
        const defined = "defaultViews" in raw ? raw.defaultViews?.[i] : undefined;
        if (!defined?.filter && collection.defaultQuery?.filter) start.filter = collection.defaultQuery.filter;
        if (!defined?.sorts && collection.defaultQuery?.sorts) start.sorts = collection.defaultQuery.sorts;
      });
    }
    return [
      {
        ...board,
        id,
        title: text(collection?.title ?? view.title, view.localId),
        extensionId: view.extensionId,
        collection,
        expectedRuntime: runtime,
        scope: { project_id: projectId, extension_id: source.installedSource.extension_id, board_id: view.localId },
      },
    ];
  });
  const headless = Array.from(collections).flatMap(([id, collection]) => {
    const { extensionId, localId, defaultQuery } = collection;
    const command = runtime.commands.find(
      (item) => item.id === collection.fieldsCommandId && item.extensionId === extensionId,
    );
    const source = command && sourceFor(command.sourcePath);
    if (!source) return [];
    const body = {
      defaultActiveViewId: undefined,
      defaultFilter: defaultQuery?.filter,
      defaultSorts: defaultQuery?.sorts,
    };
    // Existing clients require display settings, including for queries created from the CLI.
    return [
      {
        id,
        extensionId,
        collection,
        expectedRuntime: runtime,
        kind: "collection" as const,
        title: text(collection.title ?? localId, localId),
        scope: { project_id: projectId, extension_id: source.installedSource.extension_id, board_id: localId },
        body,
        ...localized(id, kanbanBuiltInViews(body)),
      },
    ];
  });
  return [...extensions, ...headless, nativeWorkspaceBoard(projectId)];
};
export type ResolvedBoard = Awaited<ReturnType<typeof getBoards>>[number];
export const requireBoard = async (deps: BoardViewsDeps, projectId: string, boardId: string) => {
  const board = (await getBoards(deps, projectId)).find((item) => {
    if (item.id === boardId) return true;
    if (item.extensionId === null) return false;
    const historical = historicalExtensionId(item.extensionId);
    const localId = item.scope.board_id;
    return (
      boardId === `${historical}.view.${localId}` ||
      (item.collection && (item.collection.id === boardId || boardId === `${historical}.collection.${localId}`))
    );
  });
  if (!board) throw new BoardViewError("board is not enabled", 404);
  return board;
};
const runQuery = async (
  deps: BoardViewsDeps,
  board: ResolvedBoard,
  commandId: string,
  params: Record<string, unknown>,
) => {
  const result = await executeProjectExtensionCommand(deps, {
    projectId: board.scope.project_id,
    commandId,
    ...(board.extensionId !== null && board.collection ? { expectedRuntime: board.expectedRuntime } : {}),
    body: {
      source: "api",
      params,
      ...(board.extensionId !== null && board.collection ? { requireReadOnly: true } : {}),
    },
  });
  if (result.outcome.status !== "success") throw new BoardViewError("Board fields could not be resolved", 503);
  return result.outcome.value;
};
const rendererOf = (board: ResolvedBoard) => ({
  rendererId: board.id,
  projectId: board.scope.project_id,
  invocation: { placement: "visible" as const },
});
const conditionsOf = (kind: ViewFieldKind) => [...VIEW_FILTER_CONDITIONS[kind]];
// The card title is a field of every board, so views can filter and sort by it.
const titleField: BoardField = {
  id: "title",
  label: "Title",
  kind: "string",
  conditions: conditionsOf("string"),
  filterable: true,
  groupable: false,
  sortable: true,
  displayable: false,
};
const resolveKanbanFields = async (
  deps: BoardViewsDeps,
  board: Extract<ResolvedBoard, { kind: "kanban" | "resourceList" }>,
) => {
  const result = await runQuery(deps, board, board.body.queryHandlerId, {
    renderer: rendererOf(board),
    settings: board.settings,
    filter: EMPTY_VIEW_FILTER,
    sorts: [],
    ...(board.body.queryMode === "paged"
      ? {
          page: {
            limit: 1,
            offset: 0,
            fields: ["title", ...(board.body.attributes ?? []).map((attribute) => attribute.id)],
            search: "",
          },
        }
      : {}),
    ...(board.body.supportsFieldsOnly ? { fieldsOnly: true as const } : {}),
  } satisfies KanbanRendererQueryParams);
  const rawAttributes = result && typeof result === "object" && "attributes" in result ? result.attributes : undefined;
  if (board.body.supportsFieldsOnly && rawAttributes === undefined)
    throw new BoardViewError("Board fields could not be resolved", 503);
  const attributes =
    rawAttributes === undefined
      ? (board.body.attributes ?? [])
      : (extensionKanbanRendererRecordSchema.shape.attributes.parse(rawAttributes) ?? []);
  const fields = await Promise.all(
    attributes.map(async (attribute) => {
      const kind = attribute.type.kind;
      let options: BoardField["options"];
      if (kind === "enum" || kind === "enum-multi")
        options = attribute.type.options.map((option) => ({
          value: option.value,
          label: text(option.label, option.value),
        }));
      return {
        id: attribute.id,
        label: text(attribute.label, attribute.id),
        kind,
        conditions: conditionsOf(kind),
        filterable: attribute.filterable ?? false,
        groupable: attribute.groupable ?? false,
        sortable: attribute.sortable ?? false,
        displayable: attribute.displayable ?? true,
        ...(options ? { options } : {}),
        ...(attribute.type.kind === "boolean" && attribute.type.legacyValues
          ? { legacyValues: attribute.type.legacyValues }
          : {}),
      } satisfies BoardField;
    }),
  );
  return fields.some((field) => field.id === titleField.id) ? fields : [titleField, ...fields];
};
const dataTableResultSchema = z.object({
  rows: z.array(z.object({ values: z.record(z.string(), z.unknown()) })),
  columns: extensionDataTableRendererRecordSchema.shape.columns,
});
type DataTableColumn = NonNullable<z.infer<typeof dataTableResultSchema>["columns"]>[number];
const resolveDataTableFields = async (
  deps: BoardViewsDeps,
  board: Extract<ResolvedBoard, { kind: "dataTable"; extensionId: string }>,
) => {
  const parsed = dataTableResultSchema.safeParse(
    await runQuery(deps, board, board.body.queryHandlerId, {
      renderer: rendererOf(board),
      filter: EMPTY_VIEW_FILTER,
      sorts: [],
      settings: board.settings,
      ...(board.body.queryMode === "paged"
        ? {
            page: {
              limit: 1,
              offset: 0,
              fields: (board.body.columns ?? []).map(({ id }) => id),
              search: "",
            },
          }
        : {}),
    } satisfies DataTableRendererQueryParams),
  );
  if (!parsed.success) throw new BoardViewError("Table fields could not be resolved", 503);
  const result = parsed.data;
  // The same order the table uses to choose its columns.
  const firstRow = result.rows[0];
  const columns: DataTableColumn[] =
    result.columns ?? board.body.columns ?? (firstRow ? Object.keys(firstRow.values).map((id) => ({ id })) : []);
  return columns.map((column) => {
    const kind = resolveDataTableFieldKind(
      result.rows.map((row) => row.values[column.id]),
      column,
    );
    return {
      id: column.id,
      label: text(column.label, column.id),
      kind,
      conditions: conditionsOf(kind),
      filterable: column.filterable ?? true,
      groupable: column.groupable ?? false,
      sortable: true,
      displayable: true,
    } satisfies BoardField;
  });
};
const collectionFields = z.object({
  fields: z
    .array(
      boardFieldSchema.omit({ conditions: true }).extend({
        id: z.string().min(1),
        groupable: z.boolean().default(false),
        displayable: z.boolean().default(true),
      }),
    )
    .min(1),
});
export const resolveBoardFields = async (deps: BoardViewsDeps, board: ResolvedBoard) => {
  if (board.extensionId === null) return nativeWorkspaceFields();
  if (board.collection) {
    const parsed = collectionFields.safeParse(await runQuery(deps, board, board.collection.fieldsCommandId, {}));
    if (!parsed.success || new Set(parsed.data.fields.map((field) => field.id)).size !== parsed.data.fields.length)
      throw new BoardViewError("Collection fields could not be resolved", 503);
    return parsed.data.fields.map((field) => ({ ...field, conditions: conditionsOf(field.kind) }));
  }
  if (board.kind === "collection") throw new BoardViewError("Collection is not available", 503);
  return board.kind !== "dataTable" ? resolveKanbanFields(deps, board) : resolveDataTableFields(deps, board);
};
