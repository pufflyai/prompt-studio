import type { ExtensionOAuthStatus } from "@pstdio/sdk/extensions";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { BusyButton } from "../../../shared/components/busy-button";

const key = "projectSettings.extensionsPanel.connections";
const statuses = {
  authorizing: "oauthAuthorizing",
  connected: "connected",
  disconnected: "notConnected",
  reconnect_required: "oauthReconnectRequired",
} as const;

interface OAuthConnectionControlsProps {
  label: string;
  status: ExtensionOAuthStatus["status"] | undefined;
  authorizationFailed?: boolean;
  busy?: "connect" | "disconnect";
  authorizationUrl?: string;
  error?: ReactNode;
  failed?: boolean;
  onConnect: () => void;
  onDisconnect: () => void;
  onRetry?: () => void;
}

export const ExtensionOAuthConnectionControls = (props: OAuthConnectionControlsProps) => {
  const {
    label,
    status,
    authorizationFailed,
    busy,
    authorizationUrl,
    error,
    failed,
    onConnect,
    onDisconnect,
    onRetry,
  } = props;
  const { t } = useTranslation("projects");
  const connected = status === "connected";
  const authorizing = status === "authorizing";
  return (
    <div
      className="dashboard-stack"
      style={{
        gap: "var(--pstdio-space-lg)",
        position: "relative",
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: "var(--pstdio-border-subtle)",
        borderRadius: "var(--ui-radius)",
        padding: "var(--pstdio-space-xl)",
      }}
    >
      {error}
      <div className="dashboard-stack" style={{ gap: 0 }}>
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          {label}
        </p>
        {status && (
          <p
            role="status"
            className="dashboard-label-caption"
            style={{ color: connected ? "var(--pstdio-fg-success)" : "var(--ui-muted-foreground)" }}
          >
            {t(`${key}.${authorizationFailed ? "oauthAuthorizationFailed" : statuses[status]}`)}
          </p>
        )}
        {failed && <p className="dashboard-label-caption">{t(`${key}.oauthStatusFailed`)}</p>}
      </div>
      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        {failed && (
          <SdkButton data-size="xs" data-variant="outline" onClick={onRetry}>
            {t("opening.retry")}
          </SdkButton>
        )}
        {!failed && !connected && !(authorizing && authorizationUrl) && (
          <BusyButton disabled={!status || Boolean(busy)} onClick={onConnect} data-size="xs" busy={busy === "connect"}>
            {t(`${key}.${status === "reconnect_required" ? "reconnect" : "connect"}`)}
          </BusyButton>
        )}
        {authorizing && authorizationUrl && (
          <SdkButton
            data-size="xs"
            render={
              <a href={authorizationUrl} target="_blank" rel="noopener noreferrer">
                {t(`${key}.openProviderSignIn`)}
              </a>
            }
          />
        )}
        {(connected || authorizing || status === "reconnect_required") && (
          <BusyButton
            disabled={Boolean(busy)}
            onClick={onDisconnect}
            data-size="xs"
            data-variant="outline"
            busy={busy === "disconnect"}
          >
            {t(`${key}.${authorizing ? "oauthCancel" : "oauthDisconnect"}`)}
          </BusyButton>
        )}
      </div>
    </div>
  );
};
