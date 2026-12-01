import { useState } from "react";
import { useCloudContext } from "./cloud-context";
import type { useCloud } from "./use-cloud";

type CloudData = NonNullable<ReturnType<typeof useCloud>["data"]>;
const message = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause));

/**
 * Starting or stopping a project's sync. Making a project local shows the result at once and continues in the
 * background (RB 4.A.7); a failure returns to the synced state with its error.
 */
export const useProjectSync = (projectId: string, data: CloudData, refresh: () => void) => {
  const { client } = useCloudContext();
  const [syncing, setSyncing] = useState(false);
  const [madeLocal, setMadeLocal] = useState<string>();
  const [error, setError] = useState<string>();
  const confirmedLocal = data.sync.state === "local";
  if (madeLocal !== undefined && (confirmedLocal || madeLocal !== projectId)) setMadeLocal(undefined);
  const pendingLocal = madeLocal === projectId && data.sync.state !== "offline";
  return {
    local: confirmedLocal || pendingLocal,
    shown: pendingLocal ? { ...data, sync: { ...data.sync, state: "local" as const } } : data,
    syncing,
    error,
    clearError: () => setError(undefined),
    async sync() {
      setMadeLocal(undefined);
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
      setError(undefined);
      setMadeLocal(projectId);
      client.account.stopProjectSync(projectId).then(refresh, (cause: unknown) => {
        setMadeLocal((current) => (current === projectId ? undefined : current));
        setError(message(cause));
      });
    },
  };
};
