import type { ExtensionConnectionRecord, SavedExtensionSignIn } from "@pstdio/sdk/api";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useActionError } from "@/shared/components/use-action-error";
import { resolveLocalizableString } from "@/shared/extensions/extension-localization";
import { BusyButton } from "../../../shared/components/busy-button";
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
  configured: ExtensionConnectionRecord | undefined;
  savedSignIns: SavedExtensionSignIn[] | undefined;
}

const ExtensionConnectionRow = (props: ExtensionConnectionRowProps) => {
  const { projectId, definition, configured, savedSignIns } = props;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("projects");
  const connection = useExtensionConnectionActions(projectId, definition);
  const [draftUrl, setBaseUrl] = useState<string>();
  const baseUrl = draftUrl ?? configured?.baseUrl ?? "";
  const [secret, setSecret] = useState("");
  const savedSignIn = findSavedExtensionSignIn(savedSignIns, definition, configured?.baseUrl);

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
      {errorNotice}
      <div className="dashboard-stack" style={{ gap: 0 }}>
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          {resolveLocalizableString(
            definition.label,
            definition.extensionId,
            undefined,
            getRuntimeCollections(),
            projectId,
          )}
        </p>
        {definition.scope === "global" && (
          <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
            {t("projectSettings.extensionsPanel.connections.globalScope")}
          </p>
        )}

        <p
          className="dashboard-label-caption"
          style={{ color: configured?.configured ? "var(--pstdio-fg-success)" : "var(--ui-muted-foreground)" }}
        >
          {configured?.configured
            ? t("projectSettings.extensionsPanel.connections.connected")
            : t("projectSettings.extensionsPanel.connections.notConnected")}
          {configured?.lastCheck
            ? ` · ${t(
                configured.lastCheck.ok
                  ? "projectSettings.extensionsPanel.connections.lastCheckOk"
                  : "projectSettings.extensionsPanel.connections.lastCheckFailed",
                { status: configured.lastCheck.status ?? "—" },
              )}`
            : ""}
        </p>
      </div>

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <p className="dashboard-label-caption" style={{ fontWeight: 500 }}>
          {t("projectSettings.extensionsPanel.connections.endpoint")}
        </p>
        <SdkInput value={baseUrl} onChange={(event) => setBaseUrl(event.target.value)} placeholder="https://" />
      </div>
      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        <p className="dashboard-label-caption" style={{ fontWeight: 500 }}>
          {t("projectSettings.extensionsPanel.connections.credential")}
        </p>
        <SdkInput
          value={secret}
          type="password"
          onChange={(event) => setSecret(event.target.value)}
          placeholder={
            configured?.configured
              ? t("projectSettings.extensionsPanel.connections.credentialUnchanged")
              : t("projectSettings.extensionsPanel.connections.credentialRequired")
          }
        />
      </div>

      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        <BusyButton
          onClick={handleConfigure}
          disabled={connection.busy || !baseUrl || (!configured?.configured && !secret)}
          data-size="xs"
          busy={connection.phase === "configure"}
        >
          {configured?.configured
            ? t("projectSettings.extensionsPanel.connections.reconnect")
            : t("projectSettings.extensionsPanel.connections.connect")}
        </BusyButton>
        {definition.supportsCheck && (
          <BusyButton
            disabled={connection.busy || !configured?.configured}
            onClick={() => {
              clearError();
              void connection.run({ action: "check" }).catch(notifyError);
            }}
            data-size="xs"
            data-variant="outline"
            busy={connection.phase === "check"}
          >
            {t("projectSettings.extensionsPanel.connections.check")}
          </BusyButton>
        )}
        {configured?.configured && definition.scope !== "global" && (
          <BusyButton
            disabled={connection.busy}
            onClick={() => {
              clearError();
              void connection.run({ action: "disconnect" }).catch(notifyError);
            }}
            data-size="xs"
            data-variant="outline"
            busy={connection.phase === "disconnect"}
          >
            {t("projectSettings.extensionsPanel.connections.disconnectProject")}
          </BusyButton>
        )}
        {savedSignIn && (
          <BusyButton
            disabled={connection.busy}
            onClick={() => {
              clearError();
              void connection.run({ action: "revoke", baseUrl: savedSignIn.origin }).catch(notifyError);
            }}
            data-size="xs"
            data-variant="destructive"
            busy={connection.phase === "revoke"}
          >
            {definition.scope === "global"
              ? t("projectSettings.extensionsPanel.connections.revokeSignIn")
              : t("projectSettings.extensionsPanel.connections.revokeSharedSignIn")}
          </BusyButton>
        )}
      </div>
    </div>
  );
};

export const ExtensionConnectionsCard = (props: { projectId: string; definitions: ConnectionDefinition[] }) => {
  const { projectId, definitions } = props;
  const { t } = useTranslation("projects");
  const connections = useExtensionConnections(projectId);

  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
      <div className="dashboard-stack" style={{ gap: 0 }}>
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          {t("projectSettings.extensionsPanel.connections.title")}
        </p>
        <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          {t("projectSettings.extensionsPanel.connections.description")}
        </p>
      </div>
      {definitions.map((definition) => {
        const key = JSON.stringify([connections.authority, projectId, definition.id]);
        if (definition.authType === "oauth")
          return (
            <ExtensionOAuthConnectionRow
              key={key}
              projectId={projectId}
              definition={definition}
              authority={connections.authority}
            />
          );
        return (
          <ExtensionConnectionRow
            key={key}
            projectId={projectId}
            definition={definition}
            savedSignIns={connections.data?.savedSignIns}
            configured={connections.data?.connections.find(
              (connection) =>
                connection.extensionId === definition.extensionId && connection.connectionId === definition.localId,
            )}
          />
        );
      })}
    </div>
  );
};
