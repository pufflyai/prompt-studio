import { withSchedulingLock } from "../features/sessions/session-scheduler-internals";
import type { ActiveSession, createSessionStore } from "../features/sessions/session-store";
import { sessionLogger } from "../lib/logger";
import type { createFileService } from "./file-service";
import { publishRemoval } from "./removal-publication";
import { publishResourceAnchorChanges } from "./resource-anchor-events";
import type { SessionServiceDeps } from "./session-service";

const ownerIsBusy = async (owner: ActiveSession | null) => {
  if (!owner) return false;
  if (owner.session || owner.controlInvocations.size || owner.checkpointPromise) return true;
  // Do not wait for initialization while holding the scheduler lock. A settled,
  // closed conversation can be retained after a failed checkpoint; it is idle.
  const conversation = await Promise.race([owner.conversationReady, Promise.resolve(null)]).catch(() => null);
  return !conversation?.closed || Boolean(owner.session || owner.controlInvocations.size || owner.checkpointPromise);
};

const completeSessionRemoval = async (
  deps: SessionServiceDeps,
  store: ReturnType<typeof createSessionStore>,
  id: string,
  files: Pick<ReturnType<typeof createFileService>, "prepareRemoval" | "recoverRemovals">,
) => {
  await files.recoverRemovals();
  const owner = store.get(id);
  if (await ownerIsBusy(owner)) return { status: "busy" as const };
  let checkpoint: (Awaited<ReturnType<typeof files.prepareRemoval>> & { fileId: string }) | undefined;
  let result: Awaited<ReturnType<typeof deps.sessionsDb.remove>>;
  try {
    result = await deps.sessionsDb.remove(id, async (file, options?: { retainSourceUntilCommit?: boolean }) => {
      const prepared = await files.prepareRemoval(file, options);
      checkpoint = { ...prepared, fileId: file.id };
      return prepared;
    });
  } catch (error) {
    await checkpoint?.rollback();
    throw error;
  }
  if (result.status !== "removed") {
    await checkpoint?.rollback();
    return result;
  }
  if (owner) store.remove(id, owner);
  const cleanup =
    checkpoint && (result.checkpointId === checkpoint.fileId ? checkpoint.commit() : checkpoint.rollback());
  await publishRemoval(cleanup, () => {
    publishResourceAnchorChanges(deps.eventBus, result.changes, "remove");
    for (const link of result.links) deps.eventBus.emit("workspace_sessions", "delete", { id: link.id });
    for (const row of result.sessionSources) deps.eventBus.emit("sessions", "set", row);
    for (const row of result.workspaceSources) deps.eventBus.emit("workspaces", "set", row);
    deps.eventBus.emit("sessions", "delete", { id });
    deps.eventBus.emit("resource_events", "set", {
      id: crypto.randomUUID(),
      resource: { type: "session", id, extensionId: "pstdio", projectId: result.session.project_id },
    });
  });
  if (result.session.project_id)
    await deps.removeInstructionFiles?.(result.session.project_id, id).catch((err) => {
      sessionLogger.warn(
        { err, sessionId: id },
        "Could not remove materialized agent instructions after session deletion.",
      );
    });
  return result;
};

export const removeSession = (...args: Parameters<typeof completeSessionRemoval>) =>
  withSchedulingLock(async () => {
    const [deps, , id] = args;
    const remove = () => completeSessionRemoval(...args);
    return "withRemoval" in deps.sessionsDb ? deps.sessionsDb.withRemoval(id, remove) : remove();
  });
