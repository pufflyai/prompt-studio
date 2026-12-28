import { QueryClientProvider } from "@tanstack/react-query";
import { type ReactNode, useSyncExternalStore } from "react";
import { getDashboardQueryClient } from "@/lib/query-client";
import { WorkbenchConnectionProvider } from "@/workbench/public/react";
import type { connectDashboardSync } from "./dashboard-sync";

interface SyncProviderProps {
  children: ReactNode;
  sync: ReturnType<typeof connectDashboardSync>;
}
export const SyncProvider = (props: SyncProviderProps) => {
  const { sync, children } = props;
  const connected = useSyncExternalStore(sync.subscribe, sync.getSnapshot);
  return (
    <QueryClientProvider key={sync.collections.id} client={getDashboardQueryClient(sync.collections)}>
      <WorkbenchConnectionProvider connected={connected}>{children}</WorkbenchConnectionProvider>
    </QueryClientProvider>
  );
};
