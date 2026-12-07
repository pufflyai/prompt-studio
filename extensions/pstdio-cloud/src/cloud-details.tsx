import { commandRef } from "@pstdio/sdk/extensions";
import { Tooltip, TooltipContent, TooltipTrigger } from "@ui-sdk/react/tooltip";
import { useState } from "react";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon, CloudLabel } from "./cloud-label";
import { CloudProjectRecovery } from "./cloud-project-recovery";
import { CloudScroll } from "./cloud-scroll";
import { cloudStatus } from "./status";
import { SyncActivity, SyncProgress } from "./sync-activity";
import { useCloud } from "./use-cloud";

// The workbench's public settings command opens the registered panel in the shared settings surface.
const openSettings = commandRef<{ panelId: string }, void>({ extensionId: "pstdio", id: "workbench.settings.open" });

export const CloudDetails = (props: { projectId?: string }) => {
  const { projectId } = props;
  const { client } = useCloudContext();
  const cloud = useCloud(projectId, true);
  const openCloudSettings = () =>
    client.navigation.open({
      kind: "command",
      target: { command: openSettings, params: { panelId: "pstdio.cloud.settings-panel.cloud" } },
    });
  return <CloudDetailsView {...cloud} projectId={projectId} openSettings={openCloudSettings} />;
};

interface CloudDetailsViewProps extends ReturnType<typeof useCloud> {
  projectId?: string;
  openSettings(): Promise<unknown>;
}

export const CloudDetailsView = (props: CloudDetailsViewProps) => {
  const { projectId, data, online, error, refresh, openSettings } = props;
  const { t } = useCloudContext();
  const [navigationError, setNavigationError] = useState<string>();
  const navigate = async () => {
    setNavigationError(undefined);
    try {
      await openSettings();
    } catch (cause) {
      setNavigationError(String(cause));
    }
  };
  const earlyAccess = data?.account.features?.relay;
  const connected =
    data && earlyAccess && ["synced", "waiting-to-sync", "first-download-incomplete"].includes(data.sync.state);
  const status = cloudStatus(data?.account, data?.sync, data?.project, online);
  const settingsLabel = t("settings.open", "Cloud settings");
  return (
    <div className="cloud-details">
      <header className="cloud-details-header">
        <CloudIcon name="cloud" />
        <h2>{t("popover.title", "Prompt Studio Cloud")}</h2>
        <Tooltip>
          <TooltipTrigger
            data-variant="ghost"
            data-size="xs"
            data-icon="true"
            aria-label={settingsLabel}
            onClick={() => void navigate()}
          >
            <CloudIcon name="settings" />
          </TooltipTrigger>
          <TooltipContent>{settingsLabel}</TooltipContent>
        </Tooltip>
      </header>
      <CloudScroll>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
            <h3 className="cloud-label-muted">{t("account.title", "Account")}</h3>
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <CloudIcon name="user-round" />
              <span>
                {data?.account.login?.email ??
                  (data?.account.login ? t("status.signedIn", "Signed in") : t("account.signedOut", "Not signed in"))}
              </span>
            </div>
          </div>
          {connected && (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
              <h3 className="cloud-label-muted">{t("devices.title", "Devices")}</h3>
              {data.devices
                .filter((device) => device.online)
                .map((device) => (
                  <div
                    key={device.id}
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: "var(--pstdio-space-md, 0.5rem)",
                      justifyContent: "space-between",
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
                      <CloudIcon name={device.current ? "laptop" : "monitor"} />
                      <span>{device.name}</span>
                    </div>
                    <span className="cloud-label-muted">
                      {device.current ? t("devices.current", "This device") : t("devices.online", "Online")}
                    </span>
                  </div>
                ))}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
            <CloudLabel data={data} online={online} error={error ?? data?.project?.error} />
            {data && earlyAccess && status?.active && <SyncProgress sync={data.sync} />}
            {projectId && data && earlyAccess && <CloudProjectRecovery data={data} refresh={refresh} />}
          </div>
          {data && <SyncActivity sync={data.sync} />}
        </div>
      </CloudScroll>
      {navigationError && <CloudError message={navigationError} onClose={() => setNavigationError(undefined)} />}
    </div>
  );
};
