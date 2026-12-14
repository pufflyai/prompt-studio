import type { PropsStore, WebviewClient, WebviewHostProps } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery } from "@pstdio/sdk/extensions/react";
import { useState, useSyncExternalStore } from "react";
import type { commands } from "./commands";
import { type QuotaStatus, quotasChanged } from "./shared";
import { useAutoRefresh } from "./use-auto-refresh";

// Older supported hosts omit this optional prop.
export type StatusProps = WebviewHostProps & {
  statusBarContext?: { activeView?: { resource?: { type: string; id: string; extensionId?: string } } };
};

export const useActiveSession = (propsStore: PropsStore<StatusProps>) =>
  useSyncExternalStore(
    propsStore.subscribe,
    () => {
      const resource = propsStore.get().statusBarContext?.activeView?.resource;
      return resource?.type === "session" && resource.extensionId === "pstdio" ? resource.id : undefined;
    },
    () => undefined,
  );

export const useQuotaStatus = (
  client: WebviewClient<typeof commands>,
  sessionId: string | undefined,
  visible: boolean,
  preload = false,
) => {
  const source = client.commands.status.query({ sessionId }, { events: [quotasChanged] });
  const snapshot = source.getSnapshot();
  const warming = preload && snapshot.data === undefined && snapshot.error === undefined;
  const query = useWebviewCommandQuery(source, visible || warming);
  useAutoRefresh(source, visible);
  const [settled, setSettled] = useState<QuotaStatus>();
  const nextSettled = query.data ?? (query.error ? undefined : settled);
  if (nextSettled !== settled) setSettled(nextSettled);

  const pending = !query.data && !query.error;
  // Keep the previous reading through a pending request. A settled empty result clears it.
  return { ...query, pending, status: pending ? settled : query.data };
};
