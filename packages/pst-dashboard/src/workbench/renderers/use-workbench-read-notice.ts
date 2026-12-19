import { useEffect } from "react";
import type { WorkbenchCore } from "../model";
import { createWorkbenchReadNotice } from "../model/registries/notifications/workbench-read-notice";
import { useWorkbenchConnection } from "./workbench-connection-provider";

export const useWorkbenchReadNotice = (
  workbench: WorkbenchCore,
  title: string | undefined,
  status: { visible?: boolean; waiting?: boolean; failed?: boolean; scope?: string },
) => {
  const connected = useWorkbenchConnection();
  const { visible, waiting, failed, scope } = status;
  // biome-ignore lint/correctness/useExhaustiveDependencies: Changing the read scope starts a new notice lifetime.
  useEffect(() => {
    if (!title || !connected || visible === false || (!waiting && !failed)) return;
    const notice = createWorkbenchReadNotice(workbench.notifications, title);
    notice.update(failed ? "failed" : "pending");
    return notice.clear;
  }, [workbench, title, connected, visible, waiting, failed, scope]);
};
