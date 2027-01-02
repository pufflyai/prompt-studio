import { createWebviewClient, type GuestHost } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery } from "@pstdio/sdk/extensions/react";
import { createContext, type ReactNode, useState } from "react";

export const LiveProject = createContext(false);

export const ProjectPresence = ({
  host,
  projectId,
  children,
}: {
  host: GuestHost;
  projectId: string;
  children: ReactNode;
}) => {
  const [query] = useState(() =>
    createWebviewClient<Record<never, never>>(host).account.query({ service: "projectSyncStatus", projectId }),
  );
  const sync = useWebviewCommandQuery(query, true);
  const state = sync.data?.state;
  return (
    <LiveProject
      value={
        !sync.error &&
        (state === "synced" || state === "waiting-to-sync" || state === "offline" || state === "needs-attention")
      }
    >
      {children}
    </LiveProject>
  );
};
