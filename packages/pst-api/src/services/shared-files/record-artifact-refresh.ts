import { apiLogger } from "../../lib/logger";
import type { createProjectWork } from "../project-work";
import type { RecordsService } from "../records/types";
import { artifactDocumentKind, artifactRecordKind } from "./artifact-storage";

type Refresh = (projectId: string, owners: ReadonlySet<string> | undefined, signal: AbortSignal) => Promise<void>;
export const startRecordArtifactRefresh = (
  records: Pick<RecordsService, "subscribeProjectChanges">,
  work: ReturnType<typeof createProjectWork>,
  refresh: Refresh,
) => {
  const stop = new AbortController();
  const pending = new Map<string, Set<string> | undefined>();
  const active = new Map<string, Promise<void>>();
  const drain = async (projectId: string) => {
    while (pending.has(projectId) && !stop.signal.aborted) {
      const owners = pending.get(projectId);
      pending.delete(projectId);
      try {
        await work.run(projectId, (signal) => refresh(projectId, owners, signal), stop.signal, {
          cancelOnFreeze: true,
        });
      } catch (err) {
        if (!stop.signal.aborted && !work.blocked(projectId))
          apiLogger.warn(
            { err, event: "records.artifacts.refresh_failed", project_id: projectId },
            "Could not project shared files into the default workspace",
          );
      }
    }
  };
  const schedule = (id: string) => {
    if (active.has(id)) return;
    const task = Promise.resolve()
      .then(() => drain(id))
      .finally(() => {
        active.delete(id);
        if (pending.has(id)) schedule(id);
      });
    active.set(id, task);
  };
  const unsubscribe = records.subscribeProjectChanges(({ projectId, origin, kinds }) => {
    if (origin === "local" || stop.signal.aborted || work.blocked(projectId)) return;
    if (origin === "reset") pending.set(projectId, undefined);
    else {
      const owners = kinds
        .filter((kind) => kind.endsWith(`/${artifactRecordKind}`) || kind.endsWith(`/${artifactDocumentKind}`))
        .map((kind) => kind.slice(0, kind.indexOf("/")));
      if (!owners.length) return;
      if (!pending.has(projectId)) pending.set(projectId, new Set());
      for (const owner of owners) pending.get(projectId)?.add(owner);
    }
    schedule(projectId);
  });
  return async () => {
    unsubscribe();
    stop.abort();
    pending.clear();
    await Promise.all(active.values());
  };
};
