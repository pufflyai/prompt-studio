import type { RecordReadModels } from "pst-api-contracts/extension-kernel";
import { ReadModelEngine } from "pstdio-records";
import type { createPersonalIdentity } from "../../personal-history/identity";
import { personalWorkspaceSchema } from "../../personal-history/record-schemas";
import type { HistoryWorkspaceReads, PersonalWorkspace } from "../../personal-history/workspace-reads";
import type { createProjectWork } from "../../project-work";
import { coreModelKindSignature } from "../../records/core-model-declarations";
import { requestHash } from "../../records/identity";
import { recordModelError } from "../../records/read-model-inputs";
import type { SpaceHandle } from "../../records/service";
import type { LocalRecordServices, RecordsOwner, RecordsService } from "../../records/types";
import { coreKinds } from "../kinds";
import { historyRecordDto } from "./dto";
import { historyItemId, historyOwnerKey } from "./identity";
import { historyWorkspaceSchema } from "./kinds";
import type { HistoryLinkReader } from "./relations-types";
import { watchAnchorSource } from "./shared-anchors";
import { historyWorkspaceModel } from "./workspace-model";
import {
  createWorkspaceReadContext,
  sameWorkspacePrincipal,
  type WorkspaceReadPrincipal,
} from "./workspace-read-context";

export interface HistoryWorkspaceReadOptions {
  identity: ReturnType<typeof createPersonalIdentity>;
  projectWork: ReturnType<typeof createProjectWork>;
  signal?: AbortSignal;
  deviceName?: (deviceId: string) => string | undefined;
}
export interface WorkspaceReadInput extends HistoryWorkspaceReadOptions {
  records: RecordsService;
  local: LocalRecordServices;
  relations: HistoryLinkReader;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  exists(owner: RecordsOwner): boolean;
  peek(owner: RecordsOwner): SpaceHandle | undefined;
}

/** Host-only workspace lookup. Every complete result, including null, keeps its original source witness. */
export const createHistoryWorkspaceReads = (
  input: WorkspaceReadInput,
): HistoryWorkspaceReads & { close(): Promise<void> } => {
  const context = createWorkspaceReadContext(input);
  const available = (projectId: string) => {
    const project = input.local.projects.get(projectId);
    return (
      input.projectWork.canRead(projectId) && !input.projectWork.blocked(projectId) && !!project && !project.deleted_at
    );
  };
  const project = async (
    models: RecordReadModels,
    scope: WorkspaceReadPrincipal,
    projectId: string,
    key: string,
    shorthand: boolean,
    signal: AbortSignal,
  ) => {
    const prepared = await models.prepare({ bundle: historyWorkspaceModel.id, parameters: {} }, { signal });
    let selected: Awaited<ReturnType<RecordReadModels["select"]>>;
    let row: PersonalWorkspace | null = null;
    try {
      const login = scope.login!;
      let plan = shorthand ? "byShorthand" : "byId";
      if (shorthand && !key) plan = "byEmptyShorthand";
      selected = await models.select(
        {
          binding: prepared.binding,
          plan,
          args: {
            project: projectId,
            user: historyOwnerKey(login),
            localDevice: login.deviceId,
            ...(!shorthand || key ? { key } : {}),
          },
        },
        { signal },
      );
      const page = await models.project(
        { selection: selected.selection, fields: ["snapshot"], limit: shorthand ? 2 : 1 },
        { signal },
      );
      const values = page.rows.map((result) => {
        const value = historyWorkspaceSchema.parse(result.fields.snapshot);
        if (
          value.projectId !== projectId ||
          value.userId !== historyOwnerKey(login) ||
          value.deviceId === login.deviceId ||
          result.id !== historyItemId("workspace", value.deviceId, value.entityId) ||
          (!shorthand && value.entityId !== key) ||
          (shorthand && key && value.row.workspace_shorthand !== key)
        )
          throw new Error("History workspace does not match the selected source");
        return value;
      });
      if (values.length === 1) {
        const dto = await historyRecordDto(
          { owner: login, relations: input.relations, signal, deviceName: input.deviceName },
          "workspace",
          values[0]!,
        );
        row = personalWorkspaceSchema.parse(dto.row);
      }
    } catch (error) {
      try {
        await prepared.close();
      } catch (cleanup) {
        throw new AggregateError([error, cleanup], "History workspace lookup and cleanup failed");
      }
      throw error;
    }
    // Normal prepare admitted this static catalog. Its existing context/read-at outlives the consumer lease.
    await prepared.close();
    return { selected, row };
  };
  const lookup = (
    projectId: string,
    key: string,
    shorthand: boolean,
    scope: WorkspaceReadPrincipal,
    upstream: AbortSignal,
  ) =>
    input.projectWork.run(
      projectId,
      async (signal) => {
        context.assertCurrent(scope, signal);
        if (!available(projectId)) return { row: null, current: true };
        const owner: RecordsOwner = {
          projectId,
          ownerId: "core",
          space: { type: "private", userId: historyOwnerKey(scope.login!) },
          signal,
        };
        const handle = await input.open(owner);
        const currentLinks = await watchAnchorSource(input, projectId, signal);
        context.assertCurrent(scope, signal);
        const models = input.records.forReadModels(owner);
        const result = await project(models, scope, projectId, key, shorthand, signal);
        const current = await context.principal(signal);
        context.assertCurrent(current, signal);
        if (!sameWorkspacePrincipal(scope, current)) return { row: null, current: false };
        const clock = requestHash(ReadModelEngine.sourceClock(handle.store));
        await models.validate({ at: result.selected.at }, { signal });
        // No await or cleanup after this complete synchronous delivery fence.
        context.assertCurrent(current, signal);
        if (!available(projectId) || input.peek(owner) !== handle)
          throw recordModelError("model_source_changed", "History project or Store closed");
        if (!currentLinks() || clock !== requestHash(ReadModelEngine.sourceClock(handle.store)))
          throw recordModelError("model_read_stale");
        if (input.records.kindSignature(owner, coreKinds) !== coreModelKindSignature)
          throw recordModelError("model_source_changed", "History Core declaration changed");
        if (result.row) input.identity.remember("workspaces", result.row.id, projectId);
        return { row: result.row, current: true };
      },
      upstream,
      { cancelOnFreeze: true },
    );

  const find = async (id: string, scope: WorkspaceReadPrincipal, signal: AbortSignal) => {
    let after: string | undefined;
    for (;;) {
      context.check(signal);
      const page = input.local.projects.page(after, 200);
      if (!page.length) return null;
      for (const candidate of page) {
        if (!available(candidate.id)) continue;
        const result = await lookup(candidate.id, id, false, scope, signal);
        if (!result.current || result.row) return result.row;
      }
      after = page.at(-1)!.id;
    }
  };
  return {
    close: context.close,
    getWorkspace: (id, projectId, options) =>
      context.run(options?.signal, async (signal) => {
        const scope = await context.principal(signal);
        context.assertCurrent(scope, signal);
        if (!scope.login) return null;
        if (!projectId) return find(id, scope, signal);
        return available(projectId) ? (await lookup(projectId, id, false, scope, signal)).row : null;
      }),
    getWorkspaceByShorthand: (projectId, shorthand, options) =>
      context.run(options?.signal, async (signal) => {
        const scope = await context.principal(signal);
        context.assertCurrent(scope, signal);
        if (!scope.login || !available(projectId)) return null;
        return (await lookup(projectId, shorthand, true, scope, signal)).row;
      }),
  };
};
