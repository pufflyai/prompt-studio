import { useRef, useState } from "react";
import { useCloudContext } from "./cloud-context";
import type { useCloud } from "./use-cloud";

type CloudData = NonNullable<ReturnType<typeof useCloud>["data"]>;
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * Starting or stopping a project's sync. Making a project local shows the result at once and continues in the
 * background (RB 4.A.7); a failure returns to the synced state with its error. The settings view is keyed by
 * project, so this state always belongs to `projectId`.
 */
export const useProjectSync = (projectId: string, data: CloudData, refresh: () => Promise<void>) => {
  const { client } = useCloudContext();
  const [syncing, setSyncing] = useState(false);
  const [pending, setPending] = useState<number>();
  const [error, setError] = useState<string>();
  // The latest request wins: Sync with Cloud supersedes a Make local that has not answered yet.
  const latest = useRef(0);
  const confirmedLocal = data.sync.state === "local";
  if (pending !== undefined && confirmedLocal) setPending(undefined);
  const pendingLocal = pending !== undefined && !confirmedLocal;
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
      setError(undefined);
      setPending(attempt);
      client.account
        .stopProjectSync(projectId)
        .then(
          async () => {
            if (latest.current !== attempt) return;
            await refresh();
            if (latest.current === attempt) setPending(undefined);
          },
          (cause: unknown) => {
            if (latest.current !== attempt) return;
            setPending(undefined);
            setError(message(cause));
          },
        )
        .catch(() => {});
    },
  };
};
