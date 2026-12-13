import { ReadModelEngine } from "pstdio-records";
import type { HistorySessionReads } from "../../personal-history/session-reads";
import { coreModelKindSignature } from "../../records/core-model-declarations";
import { requestHash } from "../../records/identity";
import { recordModelError } from "../../records/read-model-inputs";
import type { SpaceHandle } from "../../records/service";
import type { LocalRecordServices, RecordsOwner, RecordsService } from "../../records/types";
import { coreKinds } from "../kinds";
import { historyOwnerKey } from "./identity";
import type { HistoryLinkReader } from "./relations-types";
import { readSessionSource } from "./session-read-source";
import {
  createWorkspaceReadContext,
  sameWorkspacePrincipal,
  type WorkspaceReadPrincipal,
} from "./workspace-read-context";
import type { HistoryWorkspaceReadOptions } from "./workspace-reads";

interface SessionReadInput extends HistoryWorkspaceReadOptions {
  records: RecordsService;
  local: LocalRecordServices;
  relations: HistoryLinkReader;
  open(owner: RecordsOwner): Promise<SpaceHandle>;
  peek(owner: RecordsOwner): SpaceHandle | undefined;
}

/** One borrowed-manager owner for point DTOs and read-only previews, without losing either source witness. */
export const createHistorySessionReads = (input: SessionReadInput) => {
  const context = createWorkspaceReadContext(input);
  const empty = { session: null, queue: null };
  const available = (id: string) => {
    const project = input.local.projects.get(id);
    return input.projectWork.canRead(id) && !input.projectWork.blocked(id) && !!project && !project.deleted_at;
  };
  const fence = (
    owner: RecordsOwner,
    handle: SpaceHandle,
    clock: string,
    scope: WorkspaceReadPrincipal,
    signal: AbortSignal,
  ) => {
    context.assertCurrent(scope, signal);
    if (!available(owner.projectId) || input.peek(owner) !== handle)
      throw recordModelError("model_source_changed", "History project or Store closed");
    if (clock !== requestHash(ReadModelEngine.sourceClock(handle.store))) throw recordModelError("model_read_stale");
    if (input.records.kindSignature(owner, coreKinds) !== coreModelKindSignature)
      throw recordModelError("model_source_changed", "History Core declaration changed");
  };
  const lookup = (
    projectId: string,
    id: string,
    queue: boolean,
    scope: WorkspaceReadPrincipal,
    upstream: AbortSignal,
  ) =>
    input.projectWork.run(
      projectId,
      async (signal) => {
        context.assertCurrent(scope, signal);
        if (!available(projectId)) return { ...empty, current: true };
        const owner: RecordsOwner = {
          projectId,
          ownerId: "core",
          space: { type: "private", userId: historyOwnerKey(scope.login!) },
          signal,
        };
        const handle = await input.open(owner);
        context.assertCurrent(scope, signal);
        const models = input.records.forReadModels(owner);
        const result = await readSessionSource({ ...input, models, projectId, id, queue, scope, signal });
        const current = await context.principal(signal);
        context.assertCurrent(current, signal);
        if (!sameWorkspacePrincipal(scope, current)) return { ...empty, current: false };
        const clock = requestHash(ReadModelEngine.sourceClock(handle.store));
        for (const at of result.ats) await models.validate({ at }, { signal });
        // Nothing asynchronous or user-owned runs between this complete fence and logical delivery.
        fence(owner, handle, clock, current, signal);
        if (result.session) input.identity.remember("sessions", id, projectId);
        return { session: result.session, queue: result.queue, current: true };
      },
      upstream,
      { cancelOnFreeze: true },
    );
  const scan = async (id: string, queue: boolean, scope: WorkspaceReadPrincipal, signal: AbortSignal) => {
    let after: string | undefined;
    for (;;) {
      context.check(signal);
      const page = input.local.projects.page(after, 200);
      if (!page.length) return empty;
      for (const candidate of page) {
        if (!available(candidate.id)) continue;
        const result = await lookup(candidate.id, id, queue, scope, signal);
        if (!result.current || result.session) return result;
      }
      after = page.at(-1)!.id;
    }
  };
  const find = async (id: string, projectId: string | undefined, queue: boolean, signal: AbortSignal) => {
    const scope = await context.principal(signal);
    context.assertCurrent(scope, signal);
    if (!scope.login) return empty;
    if (projectId) return available(projectId) ? lookup(projectId, id, queue, scope, signal) : empty;
    return scan(id, queue, scope, signal);
  };
  const api: HistorySessionReads & { close(): Promise<void> } = {
    close: context.close,
    getSession: (id, projectId, options) =>
      context.run(options?.signal, async (signal) => (await find(id, projectId, false, signal)).session),
    queuedMessages: (id, projectId, options) =>
      context.run(options?.signal, async (signal) => (await find(id, projectId, true, signal)).queue),
  };
  return api;
};
