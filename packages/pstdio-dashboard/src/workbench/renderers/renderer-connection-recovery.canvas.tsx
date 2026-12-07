import { PstdioConnectionError } from "@pstdio/sdk/client";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useState } from "react";
import { createWorkbench } from "../model";
import { WorkbenchThemeProvider } from "../shell/theme/workbench-theme-provider";
import { RendererReadNotice } from "./renderer-read-notice";
import { useRendererRead } from "./use-renderer-read";

const ConnectionRecovery = () => {
  const [workbench] = useState(() => createWorkbench());
  const [backend] = useState(() => ({ available: false }));
  const [attempts, setAttempts] = useState(0);
  const read = useRendererRead({
    workbench,
    ownerKey: "connection-recovery",
    queryKey: "connection-recovery",
    load: () => {
      setAttempts((count) => count + 1);
      if (!backend.available) throw new PstdioConnectionError(new TypeError("Failed to fetch"));
      return "Loaded content";
    },
    subscribe: () => () => {},
  });
  return (
    <WorkbenchThemeProvider>
      <div
        className="dashboard-stack"
        style={{ gap: "var(--pstdio-space-xl)", position: "relative", padding: "var(--pstdio-space-xl)" }}
      >
        <p>Read attempts {attempts}</p>
        <SdkButton
          onClick={() => {
            backend.available = true;
          }}
        >
          Restore response
        </SdkButton>
        {read.error ? <RendererReadNotice error={read.error} retry={read.retry} /> : null}
        {read.value ? <p>{read.value}</p> : null}
        {read.loading ? <p>Loading</p> : null}
      </div>
    </WorkbenchThemeProvider>
  );
};

export default {
  title: "UI V1/Product/Workbench/Views/Connection recovery",
  component: ConnectionRecovery,
  description:
    "An initial page read waits quietly for the backend and retries automatically, even while live sync remains connected.",
};

export const InitialConnectionFailure = {};
