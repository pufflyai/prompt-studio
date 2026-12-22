import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { ExtensionOAuthStatus } from "@pstdio/sdk/extensions";
import { CopyButton, SettingsGroup, SettingsRow } from "@pstdio/ui";
import { ArrowUpRight } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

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
  userCode?: string;
  setupUrl?: string;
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
    userCode,
    setupUrl,
    error,
    failed,
    onConnect,
    onDisconnect,
    onRetry,
  } = props;
  const { t } = useTranslation("projects");
  const connected = status === "connected";
  const authorizing = status === "authorizing";
  const description = status && t(`${key}.${authorizationFailed ? "oauthAuthorizationFailed" : statuses[status]}`);
  return (
    <Stack position="relative" gap="0">
      {error}
      <SettingsGroup>
        <SettingsRow
          label={label}
          wide
          description={
            <Text as="span" role="status">
              {failed ? t(`${key}.oauthStatusFailed`) : description}
            </Text>
          }
        >
          <HStack gap="xs" flexWrap="wrap">
            {setupUrl && !authorizing && (
              <Button size="xs" variant="outline" asChild>
                <a href={setupUrl} target="_blank" rel="noopener noreferrer">
                  {t(`${key}.oauthSetup`)}
                  <ArrowUpRight size={12} />
                </a>
              </Button>
            )}
            {failed && (
              <Button size="xs" variant="outline" onClick={onRetry}>
                {t("opening.retry")}
              </Button>
            )}
            {!failed && !connected && !(authorizing && authorizationUrl) && (
              <Button size="xs" disabled={!status || Boolean(busy)} loading={busy === "connect"} onClick={onConnect}>
                {t(`${key}.${status === "reconnect_required" ? "reconnect" : "connect"}`)}
              </Button>
            )}
            {authorizing && authorizationUrl && (
              <Button size="xs" asChild>
                <a href={authorizationUrl} target="_blank" rel="noopener noreferrer">
                  {t(`${key}.openProviderSignIn`)}
                </a>
              </Button>
            )}
            {(connected || authorizing || status === "reconnect_required") && (
              <Button
                size="xs"
                variant="outline"
                disabled={Boolean(busy)}
                loading={busy === "disconnect"}
                onClick={onDisconnect}
              >
                {t(`${key}.${authorizing ? "oauthCancel" : "oauthDisconnect"}`)}
              </Button>
            )}
          </HStack>
        </SettingsRow>
        {authorizing && userCode && (
          <HStack gap="xs" flexWrap="wrap" paddingX="md" paddingBottom="sm">
            <Text textStyle="label/XS">{t(`${key}.oauthEnterCode`)}</Text>
            <Text as="code" userSelect="all" fontFamily="mono">
              {userCode}
            </Text>
            <CopyButton size="2xs" text={() => userCode} label={t(`${key}.oauthCopyCode`)} />
          </HStack>
        )}
      </SettingsGroup>
    </Stack>
  );
};
