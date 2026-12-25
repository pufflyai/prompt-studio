import { pageBoundary, pageLimit, queryPage, type WorkspaceQuery } from "pst-api-contracts";
import type {
  ExtensionSessionQuery,
  JsonObject,
  RecordModelCursor,
  RecordReadModels,
} from "pst-api-contracts/extension-kernel";
import { decodeSessionCursor, encodeSessionCursor } from "pst-db/sqlite";
import { ReadModelEngine } from "pstdio-records";
import { personalSessionSchema, personalWorkspaceSchema } from "../../personal-history/record-schemas";
import { coreModelKindSignature } from "../../records/core-model-declarations";
import { requestHash } from "../../records/identity";
import { recordModelError } from "../../records/read-model-inputs";
import { coreKinds } from "../kinds";
import { type HistoryDtoSource, historyRecordDto } from "./dto";
import { historyItemId, historyOwnerKey } from "./identity";
import { historySessionSchema, historyWorkspaceSchema } from "./kinds";
import { createHistoryQueries, type HistoryQueryInput } from "./queries";
import { historySessionModel } from "./session-model";
import { watchAnchorSource } from "./shared-anchors";
import { historyWorkspaceModel } from "./workspace-model";
import { createWorkspaceReadContext, sameWorkspacePrincipal } from "./workspace-read-context";
import type { WorkspaceReadInput } from "./workspace-reads";

type Anchor = NonNullable<ExtensionSessionQuery["anchor"]>;
const matches = (projectId: string, anchors: Anchor[], target: Anchor) =>
  (!target.projectId || target.projectId === projectId) &&
  anchors.some(
    (ref) =>
      ref.type === target.type &&
      ref.id === target.id &&
      (!target.extensionId || ref.extensionId === target.extensionId) &&
      (!ref.projectId || ref.projectId === projectId),
  );
const date = (value?: string) => (value ? new Date(value).toISOString() : "");
type Source = HistoryQueryInput & { signal: AbortSignal };
interface Request<T, V extends HistoryDtoSource & { userId: string }> {
  kind: "session" | "workspace";
  plan: string;
  args: JsonObject;
  limit: number;
  schema: { parse(value: unknown): V };
  parse(input: Source, snapshot: V): Promise<T | undefined>;
}

const projectRows = async <T, V extends HistoryDtoSource & { userId: string }>(
  models: RecordReadModels,
  input: Source,
  request: Request<T, V>,
  check: () => void,
) => {
  const { projectId, owner: login, signal } = input;
  const user = historyOwnerKey(login);
  const session = request.kind === "session";
  const bundle = session ? historySessionModel.id : historyWorkspaceModel.id;
  const prepared = await models.prepare({ bundle, parameters: {} }, { signal });
  const rows: T[] = [];

  try {
    const args = { ...request.args, project: projectId, user, localDevice: input.deviceId };
    const selected = await models.select({ binding: prepared.binding, plan: request.plan, args }, { signal });

    let after: RecordModelCursor | undefined;
    do {
      const page = await models.project(
        {
          selection: selected.selection,
          fields: ["snapshot"],
          limit: Math.min(100, request.limit - rows.length),
          after,
        },
        { signal },
      );
      for (const result of page.rows) {
        check();
        const source = request.schema.parse(result.fields.snapshot);
        if (
          source.projectId !== projectId ||
          source.userId !== user ||
          source.deviceId === input.deviceId ||
          result.id !== historyItemId(request.kind, source.deviceId, source.entityId)
        )
          throw new Error("History list row does not match the selected source");
        const row = await request.parse(input, source);
        if (row) rows.push(row);
      }
      after = page.after;
    } while (after && rows.length < request.limit);
    return { rows, at: selected.at };
  } finally {
    await prepared.close();
  }
};
// One selection covers every projected window, including rows skipped by relation filters.
export const createHistoryLists = (input: WorkspaceReadInput) => {
  const context = createWorkspaceReadContext(input);
  const visible = (id: string) => {
    const project = input.local.projects.get(id);
    return !!project && !project.deleted_at && input.projectWork.canRead(id) && !input.projectWork.blocked(id);
  };
  const list = <T extends { id: string }, V extends HistoryDtoSource & { userId: string }>(
    projectId: string,
    request: Request<T, V>,
  ) =>
    context.run(undefined, async (active) => {
      const scope = await context.principal(active);
      const login = scope.login;
      if (!login || !visible(projectId)) return [];
      return input.projectWork.run(
        projectId,
        async (signal) => {
          context.assertCurrent(scope, signal);
          const user = historyOwnerKey(login);
          const owner = { projectId, ownerId: "core", space: { type: "private" as const, userId: user }, signal };
          const handle = await input.open(owner);
          const currentLinks = await watchAnchorSource(input, projectId, signal);
          const models = input.records.forReadModels(owner);
          const collection = request.kind === "session" ? "sessions" : "workspaces";
          const { rows, at } = await projectRows(
            models,
            { ...input, owner: login, deviceId: login.deviceId, projectId, signal },
            request,
            () => context.assertCurrent(scope, signal),
          );
          const current = await context.principal(signal);
          if (!sameWorkspacePrincipal(scope, current)) return [];
          const clock = requestHash(ReadModelEngine.sourceClock(handle.store));
          await models.validate({ at }, { signal });
          context.assertCurrent(current, signal);
          if (
            !visible(projectId) ||
            input.peek(owner) !== handle ||
            input.records.kindSignature(owner, coreKinds) !== coreModelKindSignature
          )
            throw recordModelError("model_source_changed");
          if (!currentLinks() || clock !== requestHash(ReadModelEngine.sourceClock(handle.store)))
            throw recordModelError("model_read_stale");
          rows.forEach((row) => {
            input.identity.remember(collection, row.id, projectId);
          });
          return rows;
        },
        active,
        { cancelOnFreeze: true },
      );
    });
  return {
    close: context.close,
    async queryWorkspaces(
      projectId: string,
      query: WorkspaceQuery & { includeArchived?: boolean; shorthand?: string } = {},
    ) {
      const scope = `workspaces:${projectId}`;
      const limit = pageLimit(query);
      if (query.anchors?.length === 0) return { rows: [], nextCursor: null };
      const rows = await list(projectId, {
        kind: "workspace",
        schema: historyWorkspaceSchema,
        plan: "workspaceList",
        args: {
          afterId: pageBoundary(query.cursor, scope) ?? "",
          includeArchived: !!query.includeArchived,
          anyShorthand: !query.shorthand,
          shorthand: query.shorthand ?? "",
        },
        limit: limit + 1,
        async parse(source, snapshot) {
          const dto = await historyRecordDto(source, "workspace", snapshot);
          if (query.anchors && !query.anchors.some((anchor) => matches(projectId, dto.row.anchors_json, anchor)))
            return;
          return personalWorkspaceSchema.parse(dto.row);
        },
      });
      return queryPage(rows, limit, scope);
    },
    async querySessions(projectId: string, query: ExtensionSessionQuery = {}, options: { unpaged?: boolean } = {}) {
      const cursor = query.cursor ? decodeSessionCursor(query.cursor, projectId, query.orderBy) : null;
      const limit = pageLimit(query);
      const rows = await list(projectId, {
        kind: "session",
        schema: historySessionSchema,
        plan: query.orderBy ?? "created",
        limit: options.unpaged ? Infinity : limit + 1,
        args: {
          first: !cursor,
          afterId: cursor?.id ?? "",
          afterTime: cursor?.timestamp ?? "",
          includeArchived: !!query.includeArchived,
          agent: query.agent ?? "",
          workspace: query.workspaceId ?? "",
          anyAgent: !query.agent,
          anyWorkspace: !query.workspaceId,
          noEnd: !query.createdTo,
          noStart: !query.createdFrom,
          noUpdate: !query.updatedFrom,
          allIds: !query.ids,
          ids: query.ids ?? [],
          allStatuses: !query.status,
          status: query.status ?? [],
          createdFrom: date(query.createdFrom),
          createdTo: date(query.createdTo),
          updatedFrom: date(query.updatedFrom),
        },
        async parse(source, value) {
          if (query.search && !value.row.title.toLowerCase().includes(query.search.toLowerCase())) return;
          const dto = await historyRecordDto(source, "session", value);
          if (query.anchor && !matches(projectId, dto.row.anchors_json, query.anchor)) {
            if (!query.includeWorkspaceAnchors || !dto.workspaceId) return;
            const queries = createHistoryQueries(source);
            try {
              const workspace = await queries.workspace(dto.workspaceId, dto.deviceId);
              if (
                !workspace ||
                workspace.row.deleted_at ||
                !matches(projectId, workspace.row.anchors_json, query.anchor)
              )
                return;
            } finally {
              queries.close();
            }
          }
          const row = personalSessionSchema.parse(dto.row);
          return { ...row, usage_json: row.usage_json ?? null };
        },
      });
      if (options.unpaged || rows.length <= limit) return { rows, nextCursor: null };
      const last = rows[limit - 1]!;
      const activity_at = [
        last.created_at,
        last.updated_at,
        last.last_request_started ?? "",
        last.last_request_ended ?? "",
      ]
        .sort()
        .at(-1)!;
      return {
        rows: rows.slice(0, limit),
        nextCursor: encodeSessionCursor(projectId, query, { ...last, activity_at }),
      };
    },
  };
};
