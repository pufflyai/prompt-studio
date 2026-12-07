import type { Settings, UpdateSettingsInput } from "@pstdio/sdk/api";
import { ActionErrorSlot, AlertMessage, ReadErrorRecovery, SettingsContentSkeleton, Switch } from "@pstdio/ui";
import { ParamEditorRow } from "@pstdio/ui/param-editor";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { useTranslation } from "react-i18next";
import { useSettings, useSettingsRecovery, useUpdateSettings } from "../data/use-settings";

type BetaFeatureSettings = Pick<Settings, "notifications_enabled" | "machine_tokens_enabled">;

interface BetaFeaturesContentProps {
  settings?: BetaFeatureSettings;
  pending?: UpdateSettingsInput;
  onDismiss?: () => void;
  onCheck?: () => void;
  error?: string;
  onChange: (update: UpdateSettingsInput) => void;
  onRetry: () => void;
}

export const BetaFeaturesContent = (props: BetaFeaturesContentProps) => {
  const { settings, pending, error, onChange, onRetry, onDismiss, onCheck } = props;
  const { t } = useTranslation("settings");
  const features = [
    {
      key: "notifications_enabled",
      label: t("betaFeatures.notifications"),
      description: t("betaFeatures.notificationsDescription"),
    },
    {
      key: "machine_tokens_enabled",
      label: t("betaFeatures.machineTokens"),
      description: t("betaFeatures.machineTokensDescription"),
    },
  ] as const;
  if (!settings && error)
    return <ReadErrorRecovery title={error} retry={onRetry} retryLabel={t("runtimeSettings.retry")} />;
  const recover = onCheck ?? (onDismiss ? undefined : onRetry);
  const recoveryLabel = onCheck
    ? t("betaFeatures.checkAgain", { defaultValue: "Check again" })
    : t("runtimeSettings.retry");
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)", position: "relative" }}>
      {settings
        ? features.map((feature) => {
            const checked = settings[feature.key] === true;
            return (
              <div key={feature.key} className="dashboard-stack" style={{ gap: 0 }}>
                <ParamEditorRow
                  param={{
                    id: feature.key,
                    name: feature.label,
                    type: "property",
                    value: (
                      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)" }}>
                        {pending?.[feature.key] !== undefined ? (
                          <span
                            role="status"
                            className="dashboard-label-caption"
                            style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}
                          >
                            {t("betaFeatures.saving", { defaultValue: "Saving…" })}
                          </span>
                        ) : null}
                        <Switch
                          checked={checked}
                          inputProps={{ checked, "aria-label": feature.label }}
                          onCheckedChange={({ checked }) => onChange({ [feature.key]: checked })}
                        />
                      </div>
                    ),
                  }}
                />
                <p
                  className="dashboard-text-small"
                  style={{
                    paddingInline: "var(--pstdio-space-lg)",
                    color: "var(--ui-muted-foreground)",
                    fontWeight: 400,
                  }}
                >
                  {feature.description}
                </p>
              </div>
            );
          })
        : null}
      {!settings && !error ? <SettingsContentSkeleton /> : null}
      {error ? (
        <ActionErrorSlot>
          <AlertMessage
            compact
            status="error"
            title={error}
            onClose={onDismiss}
            closeLabel={t("betaFeatures.dismissError", { defaultValue: "Dismiss alert" })}
            endElement={recover ? <SdkButton onClick={recover}>{recoveryLabel}</SdkButton> : null}
          />
        </ActionErrorSlot>
      ) : null}
    </div>
  );
};

export const BetaFeaturesPanel = () => {
  const { t } = useTranslation("settings");
  const { data, error, pending, refetch } = useSettings();
  const update = useUpdateSettings("beta-features");
  const recovery = useSettingsRecovery("beta-features");
  const failure = recovery.entry;
  const errorMessage = failure?.error instanceof Error ? failure.error.message : update.error?.message;
  const message =
    failure?.status === "unknown"
      ? t("betaFeatures.unknown", { defaultValue: "The setting change could not be confirmed." })
      : errorMessage;
  const dismiss = () => {
    if (failure) recovery.dismiss();
    update.reset();
  };
  return (
    <BetaFeaturesContent
      settings={data}
      pending={pending}
      error={message ?? error?.message}
      onDismiss={message ? dismiss : undefined}
      onCheck={recovery.check}
      onChange={(input) => update.mutate(input)}
      onRetry={() => {
        update.reset();
        void refetch();
      }}
    />
  );
};
