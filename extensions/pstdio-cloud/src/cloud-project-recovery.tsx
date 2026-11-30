import { workbenchCommands } from "@pstdio/sdk/extensions";
import { useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import type { useCloud } from "./use-cloud";

type CloudData = NonNullable<ReturnType<typeof useCloud>["data"]>;

/** Only a stopped sync or a failed project setup offers a retry; ongoing sync recovers without one. */
export const CloudProjectRecovery = (props: { data: CloudData; refresh(): void }) => {
  const { data, refresh } = props;
  const { client, t } = useCloudContext();
  const [error, setError] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const syncStopped = data.sync.state === "needs-attention";
  if (!syncStopped && data.project?.state !== "failed") return null;
  const retry = async () => {
    if (retrying) return;
    setRetrying(true);
    setError(undefined);
    try {
      await client.navigation.open({
        kind: "command",
        target: { command: workbenchCommands.retryProjectSetup },
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setRetrying(false);
      refresh();
    }
  };
  return (
    <CloudError
      inline
      message={
        error ??
        (syncStopped
          ? t("project.syncStopped", "Cloud sync stopped before this project finished downloading.")
          : (data.project?.error ?? t("project.setupFailed", "Project setup failed")))
      }
      action={
        <Button size="xs" variant="outline" loading={retrying} onClick={() => void retry()}>
          {syncStopped ? t("actions.retrySync", "Retry sync") : t("actions.retrySetup", "Retry setup")}
        </Button>
      }
    />
  );
};
