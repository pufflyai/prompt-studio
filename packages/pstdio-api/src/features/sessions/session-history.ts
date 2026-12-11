import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { SessionConversationSources, SessionMessage } from "pstdio-api-contracts";
import { normalizeMessageResults, projectToolResultRecovery, sessionMessageSchema } from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "./deps";
import { getSessionHarness } from "./get-session-harness";
import { resolveSessionInstructionPath } from "./session-instruction-files";
import { latestReply } from "./session-messages";
import { resolveSessionWorkspaceContext } from "./session-workspace-context";

type HistoryDeps = Pick<SessionsRouteDeps, "sessionService" | "fileService" | "harnessRegistry"> &
  Partial<
    Pick<
      SessionsRouteDeps,
      "workspaceSessionService" | "personalHistoryService" | "sessionQueueEntriesService" | "sessionInstructionFiles"
    >
  >;

export class SessionNotFoundError extends Error {
  constructor() {
    super("Session not found");
  }
}

const getSessionCheckpointFile = async (
  session: { session_file_id: string | null },
  deps: Pick<HistoryDeps, "fileService">,
) => {
  if (!session.session_file_id) return null;
  const file = await deps.fileService.get(session.session_file_id);
  if (!file) throw new Error("Checkpoint missing");
  return file;
};

const parseSessionCheckpoint = (data: Buffer) =>
  sessionMessageSchema
    .array()
    .parse(JSON.parse(data.toString("utf8")))
    .map(normalizeMessageResults);

export const readSessionCheckpointSnapshot = async (
  session: { session_file_id: string | null },
  deps: Pick<HistoryDeps, "fileService">,
) => {
  const file = await getSessionCheckpointFile(session, deps);
  if (!file) return { messages: null, fingerprint: "none" };
  const identity = JSON.stringify([file.id, file.storage_path, file.hash, file.updated_at]);
  let data: Buffer;
  try {
    data = await readFile(file.storage_path);
  } catch (error) {
    return {
      messages: null,
      fingerprint: `${identity}:unreadable:${(error as NodeJS.ErrnoException).code ?? "unknown"}`,
    };
  }
  // Invalid JSON still has a byte identity. Two unreadable checkpoints must
  // not compare equal if another writer replaced the file during provider I/O.
  const fingerprint = `${identity}:${createHash("sha256").update(data).digest("hex")}`;
  try {
    const messages = parseSessionCheckpoint(data);
    return { messages, fingerprint };
  } catch {
    return { messages: null, fingerprint };
  }
};

export const readSessionCheckpoint = async (
  session: { session_file_id: string | null },
  deps: Pick<HistoryDeps, "fileService">,
) => {
  const file = await getSessionCheckpointFile(session, deps);
  if (!file) return null;
  return parseSessionCheckpoint(await readFile(file.storage_path));
};

export const readSessionHistorySources = async (sessionId: string, deps: HistoryDeps) => {
  const session = await deps.sessionService.get(sessionId);
  if (!session) throw new SessionNotFoundError();
  const sources: SessionConversationSources = {
    checkpoint: null,
    native: null,
    checkpointError: null,
    nativeError: null,
  };
  const [, nativeContext] = await Promise.all([
    (async () => {
      if (!session.session_file_id) return;
      try {
        sources.checkpoint = await readSessionCheckpoint(session, deps);
      } catch {
        sources.checkpoint = null;
        sources.checkpointError = "checkpoint_unreadable";
      }
    })(),
    (async () => {
      if (!session.agent_session_id) return;
      try {
        const harness = await getSessionHarness(deps.harnessRegistry, session);
        if (!harness?.supportsHistory) return;
        const workspace = deps.workspaceSessionService
          ? await resolveSessionWorkspaceContext(deps.workspaceSessionService, sessionId, harness.cwdRequirement)
          : undefined;
        const root = workspace?.executionTarget.kind === "local" ? workspace.executionTarget.rootPath : undefined;
        const instructionsPath = await resolveSessionInstructionPath(deps, sessionId, root);
        sources.native = (
          await harness.getMessages(
            { agentSessionId: session.agent_session_id, cwd: session.cwd ?? undefined, workspace, instructionsPath },
            { projectId: session.project_id ?? undefined },
          )
        ).map(normalizeMessageResults);
        return { harness, workspace, instructionsPath };
      } catch {
        sources.nativeError = "native_unavailable";
      }
    })(),
  ]);
  return { sources, session, nativeContext };
};

const committedReplyForRecovery = (
  sources: SessionConversationSources,
  session: Awaited<ReturnType<HistoryDeps["sessionService"]["get"]>>,
) => {
  if (session?.change_positions?.reply) return session.change_positions.reply;
  if (sources.checkpoint) return latestReply(sources.checkpoint);
  const native = latestReply(sources.native ?? []);
  // Older untracked history stays quiet. Only a provably new in-flight native reply is eligible.
  const message = sources.native?.find((item) => item.id === native?.id);
  const started = Date.parse(session?.last_request_started ?? "");
  if (
    !sources.checkpointError &&
    message?.createdAt !== undefined &&
    Number.isFinite(started) &&
    message.createdAt >= started
  )
    return undefined;
  return native;
};

// The saved conversation is what the user saw. Native history adds only what it lacks, and
// an unreadable source is skipped, so a session always has a history it can continue from.
export const loadSessionHistory = async (
  sessionId: string,
  deps: HistoryDeps,
  retained?: readonly SessionMessage[],
  committedReply?: (reply: ReturnType<typeof latestReply>) => void,
) => {
  const { sources, session, nativeContext } = await readSessionHistorySources(sessionId, deps);
  if (committedReply) committedReply(committedReplyForRecovery(sources, session));
  const known = retained ? retained.map(normalizeMessageResults) : sources.checkpoint;
  if (!known) return sources.native ?? [];
  if (!sources.native || !nativeContext) return known;
  const { harness, workspace, instructionsPath } = nativeContext;
  const result = await harness.recoverMessages(
    { ...projectToolResultRecovery(known, sources.native), cwd: session.cwd ?? undefined, workspace, instructionsPath },
    { projectId: session.project_id ?? undefined },
  );
  return result.kind === "recovered" ? result.messages.map(normalizeMessageResults) : known;
};

export const getSessionHistory = async (sessionId: string, deps: HistoryDeps) => {
  if (deps.personalHistoryService && !(await deps.sessionService.get(sessionId))) {
    const remote = await deps.personalHistoryService.getSession(sessionId);
    if (!remote?.project_id) throw new SessionNotFoundError();
    return (await deps.personalHistoryService.messages(sessionId, remote.project_id)) ?? [];
  }
  while (true) {
    const entry = deps.sessionService.store.get(sessionId);
    if (entry) {
      try {
        const conversation = await entry.conversationReady;
        if (deps.sessionService.store.get(sessionId) !== entry) continue;
        return conversation.getMessages();
      } catch (error) {
        if (deps.sessionService.store.get(sessionId) !== entry) continue;
        throw error;
      }
    }
    const loaded = await loadSessionHistory(sessionId, deps);
    if (!deps.sessionService.store.get(sessionId)) return loaded;
  }
};
