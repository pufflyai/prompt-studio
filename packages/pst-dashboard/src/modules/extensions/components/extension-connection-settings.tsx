import { Button, Stack, Text } from "@chakra-ui/react";
import type { ExtensionConnectionRecord, SavedExtensionSignIn } from "@pstdio/sdk/api";
import { AlertMessage, SettingsContentSkeleton } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import {
  type ConnectionDefinition,
  useExtensionConnectionActions,
  useExtensionConnections,
} from "../data/use-extension-connections";
import { ConnectionCredentialSettings } from "./connection-credential-settings";
import { ExtensionOAuthConnectionRow } from "./extension-oauth-connection-row";

interface CredentialRowProps {
  removalOnly?: boolean;
  projectId: string;
  definition: ConnectionDefinition;
  configured?: ExtensionConnectionRecord;
  savedSignIns?: SavedExtensionSignIn[];
}

const CredentialRow = (props: CredentialRowProps) => {
  const { projectId, definition } = props;
  const actions = useExtensionConnectionActions(projectId, definition);
  return (
    <ConnectionCredentialSettings
      removalOnly={props.removalOnly}
      definition={definition}
      configured={props.configured}
      savedSignIns={props.savedSignIns}
      label={resolveLocalizableString(
        definition.label,
        definition.extensionId,
        undefined,
        getRuntimeCollections(),
        projectId,
      )}
      actions={actions}
    />
  );
};

interface ExtensionConnectionSettingsProps {
  projectId: string;
  definitions: ConnectionDefinition[];
  /** Offers only removal, for an extension that is disabled. */
  removalOnly?: boolean;
}

export const ExtensionConnectionSettings = (props: ExtensionConnectionSettingsProps) => {
  const { projectId, definitions, removalOnly } = props;
  const { t } = useTranslation("projects");
  const hasCredentials = definitions.some((definition) => definition.authType !== "oauth");
  const connections = useExtensionConnections(projectId, hasCredentials);
  return (
    <Stack gap="lg">
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("projectSettings.extensionsPanel.connections.description")}
      </Text>
      {hasCredentials && connections.isPending && <SettingsContentSkeleton />}
      {hasCredentials && connections.isError && (
        <AlertMessage
          status="error"
          title={t("projectSettings.extensionsPanel.connections.oauthStatusFailed")}
          endElement={
            <Button size="xs" onClick={() => void connections.refetch()}>
              {t("opening.retry")}
            </Button>
          }
        />
      )}
      <Stack gap="0">
        {definitions.map((definition) => {
          const key = JSON.stringify([
            connections.authority,
            projectId,
            definition.id,
            definition.baseUrl,
            definition.scope,
            definition.authType,
          ]);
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
          if (!connections.data) return null;
          return (
            <CredentialRow
              key={key}
              removalOnly={removalOnly}
              projectId={projectId}
              definition={definition}
              savedSignIns={connections.data.savedSignIns}
              configured={connections.data.connections.find(
                (connection) =>
                  connection.extensionId === definition.extensionId && connection.connectionId === definition.localId,
              )}
            />
          );
        })}
      </Stack>
    </Stack>
  );
};
