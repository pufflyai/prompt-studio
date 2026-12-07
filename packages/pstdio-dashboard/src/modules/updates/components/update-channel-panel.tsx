import { AlertMessage, SettingsContentSkeleton } from "@pstdio/ui";
import { ParamEditorRow, type ReadOnlyParam, type SelectionParam } from "@pstdio/ui/param-editor";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getWorkbenchOperations } from "../../../workbench/model/registries/mutations/operations";
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID } from "../../../workbench/shell/settings/settings-module";
import type { UpdateChannel, UpdateChannelBridge } from "../update-channel-bridge";

import { changeUpdateChannel, projectUpdateChannel } from "../update-channel-operation";

const updateChannelQueryKey = ["desktop", "update-channel"];
const appInfoQueryKey = ["desktop", "app-info"];

interface UpdateChannelContentProps {
  /** `undefined` while the channel loads. */
  channel?: UpdateChannel;
  version?: string;
  saving?: boolean;
  error?: string;
  onChange: (channel: UpdateChannel) => void;
  onDismissError: () => void;
}

export const UpdateChannelContent = (props: UpdateChannelContentProps) => {
  const { channel, version, saving, error, onChange, onDismissError } = props;
  const { t } = useTranslation("settings");
  const channelParam: SelectionParam = {
    id: "channel",
    name: t("updates.channel"),
    type: "selection",
    defaultValue: channel ?? "",
    placeholder: t("updates.loading"),
    disabled: channel === undefined,
    options: [
      { id: "stable", name: t("updates.stable") },
      { id: "nightly", name: t("updates.nightly") },
    ],
  };
  const versionParam: ReadOnlyParam = {
    id: "version",
    name: t("updates.currentVersion"),
    type: "readOnly",
    value: version ?? null,
  };

  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      {error ? <AlertMessage status="error" title={error} onClose={onDismissError} /> : null}
      <div className="dashboard-stack" style={{ gap: 0 }}>
        {channel === undefined && !error ? (
          <SettingsContentSkeleton />
        ) : (
          <ParamEditorRow
            param={channelParam}
            onChange={(_id, value) => {
              if (value === "stable" || value === "nightly") onChange(value);
            }}
          />
        )}
        {saving ? (
          <p
            role="status"
            className="dashboard-label-small"
            style={{ paddingInline: "var(--pstdio-space-lg)", fontWeight: 400, color: "var(--ui-muted-foreground)" }}
          >
            {t("updates.saving", { defaultValue: "Saving…" })}
          </p>
        ) : null}
        {channel && (
          <div
            className="dashboard-stack"
            style={{
              gap: "var(--pstdio-space-xs)",
              paddingInline: "var(--pstdio-space-lg)",
              paddingBottom: "var(--pstdio-space-md)",
            }}
          >
            <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              {channel === "nightly" ? t("updates.nightlyHelper") : t("updates.stableHelper")}
            </p>
            {channel === "nightly" && (
              <p className="dashboard-label-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                {t("updates.switchBackNote")}
              </p>
            )}
          </div>
        )}
        {version ? <ParamEditorRow param={versionParam} /> : null}
      </div>
    </div>
  );
};

interface UpdateChannelPanelProps {
  bridge: UpdateChannelBridge;
}

export const UpdateChannelPanel = (props: UpdateChannelPanelProps) => {
  const { bridge } = props;
  const { t } = useTranslation("settings");
  const queryClient = useQueryClient();
  const channel = useQuery({ queryKey: updateChannelQueryKey, queryFn: () => bridge.getUpdateChannel() });
  const appInfo = useQuery({ queryKey: appInfoQueryKey, queryFn: () => bridge.getAppInfo() });
  const operations = getWorkbenchOperations(getDashboardScopedQueries());
  const displayed = () => projectUpdateChannel(operations, channel.data);
  const selected = useSyncExternalStore(operations.subscribe, displayed, displayed);
  const change = useMutation({
    mutationFn: (next: UpdateChannel) =>
      changeUpdateChannel({
        operations,
        bridge,
        channel: next,
        sourceCommand: { id: WORKBENCH_SETTINGS_OPEN_COMMAND_ID, args: { panelId: "update-channel" } },
        async accept(confirmed, signal) {
          await queryClient.cancelQueries({ queryKey: updateChannelQueryKey });
          signal.throwIfAborted();
          queryClient.setQueryData(updateChannelQueryKey, confirmed);
        },
      }),
  });

  return (
    <UpdateChannelContent
      channel={selected ?? undefined}
      version={appInfo.data?.version}
      saving={change.isPending}
      error={change.isError ? t("updates.saveError") : undefined}
      onChange={(next) => change.mutate(next)}
      onDismissError={() => change.reset()}
    />
  );
};
