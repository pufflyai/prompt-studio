import { Button, Field, HStack, Input, type InputProps, Stack, Text } from "@chakra-ui/react";
import type { ExtensionConnectionRecord, SavedExtensionSignIn } from "@pstdio/sdk/api";
import { SettingsGroup, SettingsRow } from "@pstdio/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useActionError } from "@/shared/components/use-action-error";
import {
  type ConnectionDefinition,
  matchesConnectionSignIn,
  revokeSignInIntent,
  type useExtensionConnectionActions,
} from "../data/use-extension-connections";

type ConnectionState = Pick<ExtensionConnectionRecord, "configured" | "baseUrl" | "lastCheck">;

interface ConnectionCredentialSettingsProps {
  definition: ConnectionDefinition;
  label: string;
  configured?: ConnectionState;
  savedSignIns?: SavedExtensionSignIn[];
  actions: ReturnType<typeof useExtensionConnectionActions>;
}

const key = "projectSettings.extensionsPanel.connections";

const ConnectionField = (props: InputProps & { label: string }) => {
  const { label, disabled, ...input } = props;
  return (
    <Field.Root orientation="horizontal" gap="md" disabled={disabled}>
      <Field.Label flex="1" minW="0" overflowWrap="anywhere" textStyle="label/M/medium">
        {label}
      </Field.Label>
      <Input flex="1" minW="0" {...input} />
    </Field.Root>
  );
};

const activeConnection = (fixedOrigin: string | undefined, configured: ConnectionState | undefined) => {
  if (!fixedOrigin || !configured) return configured;
  try {
    if (new URL(configured.baseUrl).origin === fixedOrigin) return configured;
  } catch {
    return undefined;
  }
};

export const ConnectionCredentialSettings = (props: ConnectionCredentialSettingsProps) => {
  const { definition, label, configured, savedSignIns, actions: connection } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("projects");
  const [draftUrl, setBaseUrl] = useState<string>();
  const baseUrl = definition.baseUrl ?? draftUrl ?? configured?.baseUrl ?? "";
  const fixedEndpoint = definition.baseUrl !== undefined;
  const active = activeConnection(definition.baseUrl, configured);
  const [secret, setSecret] = useState("");
  const signIns = savedSignIns?.filter((item) => matchesConnectionSignIn(item, definition));

  const notifyError = (error: Error) =>
    showError({
      title: t(`${key}.actionFailed`),
      description: error.message,
    });
  const handleConfigure = () => {
    clearError();
    void connection.run({ action: "configure", baseUrl, secret: secret || undefined }).then(() => {
      setSecret("");
      setBaseUrl(undefined);
    }, notifyError);
  };

  const credentialLabel = t(fixedEndpoint ? `${key}.apiToken` : `${key}.credential`);
  const savedPlaceholder = fixedEndpoint ? "****" : t(`${key}.credentialUnchanged`);
  return (
    <Stack position="relative" gap="xs">
      {errorNotice}
      <SettingsGroup
        title={label}
        description={
          <Text as="span" role="status">
            {active?.configured ? t(`${key}.connected`) : t(`${key}.notConnected`)}
            {active?.lastCheck &&
              ` · ${t(active.lastCheck.ok ? `${key}.lastCheckOk` : `${key}.lastCheckFailed`, {
                status: active.lastCheck.status ?? "—",
              })}`}
            {definition.scope === "global" && ` · ${t(`${key}.globalScope`)}`}
          </Text>
        }
      >
        <Stack gap="md">
          {!fixedEndpoint && (
            <ConnectionField
              label={t(`${key}.endpoint`)}
              disabled={connection.busy}
              type="url"
              value={baseUrl}
              onChange={(event) => setBaseUrl(event.target.value)}
              placeholder="https://"
            />
          )}
          <ConnectionField
            label={credentialLabel}
            disabled={connection.busy}
            type="password"
            autoComplete="new-password"
            value={secret}
            onChange={(event) => setSecret(event.target.value)}
            placeholder={active?.configured ? savedPlaceholder : t(`${key}.credentialRequired`)}
          />
          <HStack gap="xs" flexWrap="wrap" justify="end" pb={signIns?.length ? "lg" : undefined}>
            <Button
              size="xs"
              onClick={handleConfigure}
              disabled={connection.busy || !baseUrl || (!secret && (fixedEndpoint || !active?.configured))}
              loading={connection.phase === "configure"}
            >
              {active?.configured ? t(`${key}.reconnect`) : t(`${key}.connect`)}
            </Button>
            {definition.supportsCheck && (
              <Button
                size="xs"
                variant="outline"
                disabled={connection.busy || !active?.configured}
                loading={connection.phase === "check"}
                onClick={() => {
                  clearError();
                  void connection.run({ action: "check" }).catch(notifyError);
                }}
              >
                {t(`${key}.check`)}
              </Button>
            )}
            {configured && definition.scope !== "global" && (
              <Button
                size="xs"
                variant="outline"
                loading={connection.phase === "disconnect"}
                disabled={connection.busy}
                onClick={() => {
                  clearError();
                  void connection.run({ action: "disconnect" }).catch(notifyError);
                }}
              >
                {t(`${key}.disconnectProject`)}
              </Button>
            )}
          </HStack>
        </Stack>
        {signIns?.map((savedSignIn) => (
          <SettingsRow key={savedSignIn.origin} label={savedSignIn.origin} wide>
            <Button
              size="xs"
              variant="destructive"
              loading={connection.phase === revokeSignInIntent(savedSignIn.origin)}
              disabled={connection.busy}
              onClick={() => {
                clearError();
                void connection.run({ action: "revoke", baseUrl: savedSignIn.origin }).catch(notifyError);
              }}
            >
              {definition.scope === "global" ? t(`${key}.revokeSignIn`) : t(`${key}.revokeSharedSignIn`)}
            </Button>
          </SettingsRow>
        ))}
      </SettingsGroup>
    </Stack>
  );
};
