import { Button, HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { ExtensionConnectionRecord, SavedExtensionSignIn } from "@pstdio/sdk/api";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useActionError } from "@/shared/components/use-action-error";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import {
  type ConnectionDefinition,
  findSavedExtensionSignIn,
  useExtensionConnectionActions,
  useExtensionConnections,
} from "../data/use-extension-connections";

import { ExtensionOAuthConnectionRow } from "./extension-oauth-connection-row";

interface ExtensionConnectionRowProps {
  projectId: string;
  definition: ConnectionDefinition;
  removalOnly?: boolean;
  configured: ExtensionConnectionRecord | undefined;
  savedSignIns: SavedExtensionSignIn[] | undefined;
}

const ConnectionCredentialInput = (props: {
  fixedEndpoint: boolean;
  saved: boolean;
  value: string;
  onChange: (value: string) => void;
}) => {
  const { fixedEndpoint, saved, value, onChange } = props;
  const { t } = useTranslation("projects");
  const credentialLabel = t(
    fixedEndpoint
      ? "projectSettings.extensionsPanel.connections.apiToken"
      : "projectSettings.extensionsPanel.connections.credential",
  );
  const savedCredentialPlaceholder = fixedEndpoint
    ? "****"
    : t("projectSettings.extensionsPanel.connections.credentialUnchanged");
  return (
    <Stack gap="2xs">
      <Text textStyle="label/XS/medium">{credentialLabel}</Text>
      <Input
        aria-label={credentialLabel}
        value={value}
        type="password"
        onChange={(event) => onChange(event.target.value)}
        placeholder={
          saved ? savedCredentialPlaceholder : t("projectSettings.extensionsPanel.connections.credentialRequired")
        }
      />
    </Stack>
  );
};

const activeConnection = (fixedOrigin: string | undefined, configured: ExtensionConnectionRecord | undefined) => {
  if (!fixedOrigin || !configured) return configured;
  try {
    if (new URL(configured.baseUrl).origin === fixedOrigin) return configured;
  } catch {
    return undefined;
  }
};

const ConnectionStatus = ({ active }: { active?: ExtensionConnectionRecord }) => {
  const { t } = useTranslation("projects");
  return (
    <Text textStyle="label/XS" color={active?.configured ? "fg.success" : "fg.muted"}>
      {active?.configured
        ? t("projectSettings.extensionsPanel.connections.connected")
        : t("projectSettings.extensionsPanel.connections.notConnected")}
      {active?.lastCheck
        ? ` · ${t(
            active.lastCheck.ok
              ? "projectSettings.extensionsPanel.connections.lastCheckOk"
              : "projectSettings.extensionsPanel.connections.lastCheckFailed",
            { status: active.lastCheck.status ?? "—" },
          )}`
        : ""}
    </Text>
  );
};

const ExtensionConnectionRow = (props: ExtensionConnectionRowProps) => {
  const { projectId, definition, configured, savedSignIns, removalOnly } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("projects");
  const connection = useExtensionConnectionActions(projectId, definition);
  const [draftUrl, setBaseUrl] = useState<string>();
  const baseUrl = definition.baseUrl ?? draftUrl ?? configured?.baseUrl ?? "";
  const fixedEndpoint = definition.baseUrl !== undefined;
  const active = activeConnection(definition.baseUrl, configured);
  const [secret, setSecret] = useState("");
  const signIns =
    fixedEndpoint || removalOnly
      ? (savedSignIns ?? []).filter((signIn) => findSavedExtensionSignIn([signIn], definition, signIn.origin))
      : [findSavedExtensionSignIn(savedSignIns, definition, configured?.baseUrl)].filter(
          (signIn) => signIn !== undefined,
        );

  const notifyError = (error: Error) =>
    showError({
      title: t("projectSettings.extensionsPanel.connections.actionFailed"),
      description: error.message,
    });
  const handleConfigure = () => {
    clearError();
    void connection.run({ action: "configure", baseUrl, secret: secret || undefined }).then(() => {
      setSecret("");
      setBaseUrl(undefined);
    }, notifyError);
  };

  return (
    <Stack position="relative" gap="sm" borderWidth="1px" borderColor="border.subtle" borderRadius="md" padding="md">
      {errorNotice}
      <Stack gap="0">
        <Text textStyle="label/S/medium">
          {resolveLocalizableString(
            definition.label,
            definition.extensionId,
            undefined,
            getRuntimeCollections(),
            projectId,
          )}
        </Text>
        {definition.scope === "global" && (
          <Text textStyle="label/XS" color="fg.muted">
            {t("projectSettings.extensionsPanel.connections.globalScope")}
          </Text>
        )}

        {(!removalOnly || (savedSignIns && !signIns.length)) && <ConnectionStatus active={active} />}
      </Stack>

      {!removalOnly && !fixedEndpoint && (
        <Stack gap="2xs">
          <Text textStyle="label/XS/medium">{t("projectSettings.extensionsPanel.connections.endpoint")}</Text>
          <Input value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://" />
        </Stack>
      )}
      {!removalOnly && (
        <ConnectionCredentialInput
          fixedEndpoint={fixedEndpoint}
          saved={Boolean(active?.configured)}
          value={secret}
          onChange={setSecret}
        />
      )}

      <HStack gap="xs" flexWrap="wrap">
        {!removalOnly && (
          <Button
            size="2xs"
            onClick={handleConfigure}
            disabled={connection.busy || !baseUrl || (!secret && (fixedEndpoint || !active?.configured))}
            loading={connection.phase === "configure"}
          >
            {active?.configured
              ? t("projectSettings.extensionsPanel.connections.reconnect")
              : t("projectSettings.extensionsPanel.connections.connect")}
          </Button>
        )}
        {!removalOnly && definition.supportsCheck && (
          <Button
            size="2xs"
            variant="outline"
            disabled={connection.busy || !active?.configured}
            loading={connection.phase === "check"}
            onClick={() => {
              clearError();
              void connection.run({ action: "check" }).catch(notifyError);
            }}
          >
            {t("projectSettings.extensionsPanel.connections.check")}
          </Button>
        )}
        {!removalOnly && configured && definition.scope !== "global" && (
          <Button
            size="2xs"
            variant="outline"
            loading={connection.phase === "disconnect"}
            disabled={connection.busy}
            onClick={() => {
              clearError();
              void connection.run({ action: "disconnect" }).catch(notifyError);
            }}
          >
            {t("projectSettings.extensionsPanel.connections.disconnectProject")}
          </Button>
        )}
        {signIns.map((savedSignIn) => (
          <Button
            key={savedSignIn.origin}
            size="2xs"
            variant="destructive"
            loading={connection.phase === "revoke"}
            disabled={connection.busy}
            onClick={() => {
              clearError();
              void connection.run({ action: "revoke", baseUrl: savedSignIn.origin }).catch(notifyError);
            }}
          >
            {definition.scope === "global"
              ? t("projectSettings.extensionsPanel.connections.revokeSignIn")
              : t("projectSettings.extensionsPanel.connections.revokeSharedSignIn")}
            {removalOnly || (fixedEndpoint && savedSignIn.origin !== baseUrl) ? ` (${savedSignIn.origin})` : ""}
          </Button>
        ))}
      </HStack>
    </Stack>
  );
};

export const ExtensionConnectionsCard = (props: {
  projectId: string;
  definitions: ConnectionDefinition[];
  removalOnly?: boolean;
}) => {
  const { projectId, definitions, removalOnly } = props;
  const { t } = useTranslation("projects");
  const connections = useExtensionConnections(projectId);

  return (
    <Stack gap="sm">
      {!removalOnly && (
        <Text textStyle="paragraph/XS/regular" color="fg.muted">
          {t("projectSettings.extensionsPanel.connections.description")}
        </Text>
      )}
      {definitions.map((definition) => {
        const key = JSON.stringify([connections.authority, projectId, definition.id, definition.baseUrl]);
        if (definition.authType === "oauth")
          return (
            <ExtensionOAuthConnectionRow
              key={key}
              removalOnly={removalOnly}
              projectId={projectId}
              definition={definition}
              authority={connections.authority}
            />
          );
        return (
          <ExtensionConnectionRow
            key={key}
            removalOnly={removalOnly}
            projectId={projectId}
            definition={definition}
            savedSignIns={connections.data?.savedSignIns}
            configured={
              removalOnly
                ? undefined
                : connections.data?.connections.find(
                    (connection) =>
                      connection.extensionId === definition.extensionId &&
                      connection.connectionId === definition.localId,
                  )
            }
          />
        );
      })}
    </Stack>
  );
};
