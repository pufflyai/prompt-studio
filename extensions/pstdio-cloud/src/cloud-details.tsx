import { IconButton, Text } from "@chakra-ui/react";
import { commandRef } from "@pstdio/sdk/extensions";
import { PopoverHeader, ScrollArea, Tooltip } from "@pstdio/ui";
import { useState } from "react";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon, CloudLabel } from "./cloud-label";
import { CloudProjectRecovery } from "./cloud-project-recovery";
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
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 0,
        minHeight: 0,
        maxHeight: "100dvh",
        overflow: "hidden",
        position: "relative",
      }}
    >
      <PopoverHeader
        icon={<CloudIcon name="cloud" />}
        title={t("popover.title", "Prompt Studio Cloud")}
        flexShrink="0"
        actions={
          <Tooltip content={settingsLabel}>
            <IconButton size="2xs" variant="ghost" aria-label={settingsLabel} onClick={() => void navigate()}>
              <CloudIcon name="settings" />
            </IconButton>
          </Tooltip>
        }
      />
      <ScrollArea minH="0" contentProps={{ paddingX: "md", paddingBottom: "sm" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
            <Text textStyle="label/S/medium" color="fg.muted">
              {t("account.title", "Account")}
            </Text>
            <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
              <CloudIcon name="user-round" />
              <Text textStyle="label/S/regular">
                {data?.account.login?.email ??
                  (data?.account.login ? t("status.signedIn", "Signed in") : t("account.signedOut", "Not signed in"))}
              </Text>
            </div>
          </div>
          {connected && (
            <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
              <Text textStyle="label/S/medium" color="fg.muted">
                {t("devices.title", "Devices")}
              </Text>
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
                      <Text textStyle="label/S/regular">{device.name}</Text>
                    </div>
                    <Text textStyle="label/S/regular" color="fg.muted">
                      {device.current ? t("devices.current", "This device") : t("devices.online", "Online")}
                    </Text>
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
      </ScrollArea>
      {navigationError && <CloudError message={navigationError} onClose={() => setNavigationError(undefined)} />}
    </div>
  );
};
