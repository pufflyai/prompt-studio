import { useRef, useState } from "react";
import { useCloudContext } from "./cloud-context";
import type { useCloud } from "./use-cloud";

type CloudData = NonNullable<ReturnType<typeof useCloud>["data"]>;
/** A Make local request shown before Cloud confirms it; `seen` is the sync status read after it settled. */
type PendingLocal = { attempt: number; settled: boolean; seen?: CloudData["sync"] };
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * Starting or stopping a project's sync. Making a project local shows the result at once and continues in the
 * background (RB 4.A.7); a failure returns to the synced state with its error. The settings view is keyed by
 * project, so this state always belongs to `projectId`.
 */
export const useProjectSync = (projectId: string, data: CloudData, refresh: () => void) => {
  const { client } = useCloudContext();
  const [syncing, setSyncing] = useState(false);
  const [pending, setPending] = useState<PendingLocal>();
  const [error, setError] = useState<string>();
  // The latest request wins: Sync with Cloud supersedes a Make local that has not answered yet.
  const latest = useRef(0);
  const confirmedLocal = data.sync.state === "local";
  // Once the request settled, the next status read from Cloud decides, even if it never reports local.
  if (pending && (confirmedLocal || (pending.seen && pending.seen !== data.sync))) setPending(undefined);
  else if (pending?.settled && !pending.seen) setPending({ ...pending, seen: data.sync });
  const pendingLocal = Boolean(pending) && !confirmedLocal;
  return {
    local: confirmedLocal || pendingLocal,
    shown:
      pendingLocal && data.sync.state !== "offline"
        ? { ...data, sync: { ...data.sync, state: "local" as const } }
        : data,
    syncing,
    error,
    clearError: () => setError(undefined),
    async sync() {
      latest.current++;
      setPending(undefined);
      setSyncing(true);
      setError(undefined);
      try {
        await client.account.syncProject(projectId);
        refresh();
      } catch (cause) {
        setError(message(cause));
      } finally {
        setSyncing(false);
      }
    },
    makeLocal() {
      const attempt = ++latest.current;
      const current = (state: PendingLocal | undefined) => state?.attempt === attempt;
      setError(undefined);
      setPending({ attempt, settled: false });
      client.account
        .stopProjectSync(projectId)
        .then(
          () => {
            if (latest.current !== attempt) return;
            setPending((state) => (current(state) ? { ...state!, settled: true } : state));
            refresh();
          },
          (cause: unknown) => {
            if (latest.current !== attempt) return;
            setPending((state) => (current(state) ? undefined : state));
            setError(message(cause));
          },
        )
        .catch(() => {});
    },
  };
};
