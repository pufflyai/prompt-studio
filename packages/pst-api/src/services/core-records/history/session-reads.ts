import { normalizeMessageResults, type SessionMessage, sessionMessageSchema } from "pst-api-contracts";
import { ReadModelEngine } from "pstdio-records";
import { sessionLogVersion } from "../../personal-history/log-publication";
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
import { readTranscript } from "./transcript";
import {
  createWorkspaceReadContext,
  sameWorkspacePrincipal,
  type WorkspaceReadPrincipal,
} from "./workspace-read-context";
import type { HistoryWorkspaceReadOptions } from "./workspace-reads";

type Selection = "session" | "queue" | "messages" | { version: string };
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
  const empty = { session: null, queue: null, messages: null };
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
  const readMessages = async (
    selection: Selection,
    result: Awaited<ReturnType<typeof readSessionSource>>,
    owner: RecordsOwner,
    signal: AbortSignal,
  ) => {
    if (!result.session || selection === "session" || selection === "queue") return null;
    if (selection !== "messages" && sessionLogVersion(result.session) !== selection.version) return null;
    if (!result.transcript) return result.session.session_file_id ? null : [];
    const bytes = readTranscript(result.transcript, input.records.forAssets(owner), signal);
    const array = await new Response(bytes).json();
    signal.throwIfAborted();
    return sessionMessageSchema.array().parse(array).map(normalizeMessageResults);
  };
  const lookup = (
    projectId: string,
    id: string,
    selection: Selection,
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
        const result = await readSessionSource({
          ...input,
          models,
          projectId,
          id,
          queue: selection === "queue",
          scope,
          signal,
        });
        const messages = await readMessages(selection, result, owner, signal);
        const current = await context.principal(signal);
        context.assertCurrent(current, signal);
        if (!sameWorkspacePrincipal(scope, current)) return { ...empty, current: false };
        const clock = requestHash(ReadModelEngine.sourceClock(handle.store));
        for (const at of result.ats) await models.validate({ at }, { signal });
        // Nothing asynchronous or user-owned runs between this complete fence and logical delivery.
        fence(owner, handle, clock, current, signal);
        if (result.session) input.identity.remember("sessions", id, projectId);
        return { session: result.session, queue: result.queue, messages, current: true };
      },
      upstream,
      { cancelOnFreeze: true },
    );
  const scan = async (id: string, selection: Selection, scope: WorkspaceReadPrincipal, signal: AbortSignal) => {
    let after: string | undefined;
    for (;;) {
      context.check(signal);
      const page = input.local.projects.page(after, 200);
      if (!page.length) return empty;
      for (const candidate of page) {
        if (!available(candidate.id)) continue;
        const result = await lookup(candidate.id, id, selection, scope, signal);
        if (!result.current || result.session) return result;
      }
      after = page.at(-1)!.id;
    }
  };
  const find = async (id: string, projectId: string | undefined, selection: Selection, signal: AbortSignal) => {
    const scope = await context.principal(signal);
    context.assertCurrent(scope, signal);
    if (!scope.login) return empty;
    if (projectId) return available(projectId) ? lookup(projectId, id, selection, scope, signal) : empty;
    return scan(id, selection, scope, signal);
  };
  const api: HistorySessionReads & {
    close(): Promise<void>;
    messages(id: string, projectId: string): Promise<SessionMessage[] | null>;
    messagesReady(id: string, projectId: string, version: string): Promise<boolean>;
  } = {
    close: context.close,
    getSession: (id, projectId, options) =>
      context.run(options?.signal, async (signal) => (await find(id, projectId, "session", signal)).session),
    queuedMessages: (id, projectId, options) =>
      context.run(options?.signal, async (signal) => (await find(id, projectId, "queue", signal)).queue),
    messages: (id, projectId) =>
      context.run(undefined, async (signal) => (await find(id, projectId, "messages", signal)).messages),
    messagesReady: (id, projectId, version) =>
      context.run(undefined, async (signal) => (await find(id, projectId, { version }, signal)).messages !== null),
  };
  return api;
};
