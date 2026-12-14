import {
  useScopedQueries,
  useWebviewCommandQuery,
  useWebviewScope,
  useWebviewVisibility,
} from "@pstdio/sdk/extensions/react";
import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { useCloudContext } from "./cloud-context";
import { createCloudQueries } from "./cloud-queries";
import type { CloudProjectState } from "./project-state";
import { cloudProjectAccount } from "./status";

const subscribeConnectivity = (listener: () => void) => {
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
};
const isOnline = () => navigator.onLine;

type CloudRead = { getSnapshot(): { data?: unknown; error?: unknown } };

export const useCloud = (projectId: string | undefined, includeDevices: boolean, options?: { preload?: boolean }) => {
  const { client } = useCloudContext();
  useWebviewScope(client.queries);
  const queries = createCloudQueries(client, projectId);
  const visible = useWebviewVisibility();
  const preload = options?.preload === true;
  const shouldRead = (query: CloudRead) => {
    const { data, error } = query.getSnapshot();
    return visible || (preload && data === undefined && error === undefined);
  };
  const account = useWebviewCommandQuery(queries.account, shouldRead(queries.account));
  const sync = useWebviewCommandQuery(
    queries.projectSync,
    account.data !== undefined && shouldRead(queries.projectSync),
  );
  const login = account.data?.login;
  const deviceQuery = includeDevices && login ? queries.devices(login) : undefined;
  const devices = useScopedQueries(deviceQuery ? [deviceQuery] : [], deviceQuery && shouldRead(deviceQuery))[0];
  const projectQuery = projectId && sync.data?.offlineReady ? queries.projectState() : undefined;
  const project = useScopedQueries(projectQuery ? [projectQuery] : [], projectQuery && shouldRead(projectQuery))[0];
  useEffect(() => {
    if (!preload || !visible || !projectQuery) return;
    // Folder preparation can finish while the details are closed and its preloaded read is detached.
    const controller = new AbortController();
    void projectQuery.refresh(controller.signal).catch(() => {});
    return () => controller.abort();
  }, [preload, visible, projectQuery]);
  const [refreshOwner, setRefreshOwner] = useState<{
    account: typeof queries.account;
    sync: typeof queries.projectSync;
    devices: typeof deviceQuery;
    project: typeof projectQuery;
    abort: AbortController;
  }>();
  useLayoutEffect(() => {
    if (!visible) return;
    const abort = new AbortController();
    setRefreshOwner({
      account: queries.account,
      sync: queries.projectSync,
      devices: deviceQuery,
      project: projectQuery,
      abort,
    });
    return () => abort.abort();
  }, [visible, queries.account, queries.projectSync, deviceQuery, projectQuery]);
  const pendingPreparation: CloudProjectState | undefined =
    projectQuery && !project?.error ? { state: "preparing" } : undefined;
  const online = useSyncExternalStore(subscribeConnectivity, isOnline);
  return {
    data:
      account.data && sync.data
        ? {
            account: account.data,
            ...cloudProjectAccount(account.data, projectId),
            sync: online ? sync.data : { ...sync.data, state: "offline" as const },
            signingIn: account.data.loginAttempt?.status === "pending",
            devices: devices?.data ?? [],
            project: project?.data ?? pendingPreparation,
          }
        : undefined,
    online,
    error: account.error?.message ?? sync.error?.message ?? project?.error?.message ?? devices?.error?.message,
    refresh: async () => {
      const signal = refreshOwner?.abort.signal;
      if (
        !visible ||
        !signal ||
        signal.aborted ||
        refreshOwner?.account !== queries.account ||
        refreshOwner?.sync !== queries.projectSync ||
        refreshOwner?.devices !== deviceQuery ||
        refreshOwner?.project !== projectQuery
      )
        return;
      for (const query of [queries.account, deviceQuery, projectQuery])
        if (query) void query.refresh(signal).catch(() => {});
      await queries.projectSync.refresh(signal).catch(() => {});
    },
  };
};
