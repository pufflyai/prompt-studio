import type { WireExtensionServicesInput } from "./app-extension-services";
import { createConnectionSecretStore } from "./features/extensions/default-connection-secret-store";
import { createExtensionConnectionService } from "./features/extensions/extension-connection-service";
import type { createProjectExtensionRuntimeCatalog } from "./features/extensions/project-extension-runtime-catalog";
import { apiLogger } from "./lib/logger";
import type { createExtensionService } from "./services/extension-service";

const connectionSecrets = async (input: WireExtensionServicesInput) =>
  input.dependencies.connectionSecretStore ??
  createConnectionSecretStore({
    storageRoot: input.storageRoot,
    experimental: input.storage.extensionApiMode.storage === "records",
    isReferenced: (ref) => input.extensionConnectionsDBService.credentials.isReferenced(ref),
    onFallback: (reason) =>
      apiLogger.warn({ event: "extension.secrets.file_fallback", reason }, "Connection secrets use local files."),
  });

export const createAppExtensionConnections = async (
  input: WireExtensionServicesInput,
  extensionService: ReturnType<typeof createExtensionService>,
  extensionRuntimeCatalog: ReturnType<typeof createProjectExtensionRuntimeCatalog>,
) =>
  createExtensionConnectionService({
    connectionsDBService: input.extensionConnectionsDBService,
    secretStore: await connectionSecrets(input),
    onOAuthGrantChanged: ({ projectId, extensionId }) =>
      input.eventBus.emit("extension_events", "set", {
        id: crypto.randomUUID(),
        projectId,
        extensionId,
        eventId: "pstdio.host.event.connection-oauth.changed",
      }),
    oauthOwner: async () => {
      const { login, signInRequired } = await input.accountService.status();
      if (signInRequired) throw new Error("Sign in to Prompt Studio to use this connection.");
      return login ? JSON.stringify([login.managerOrigin, login.accountId]) : "local";
    },
    getContribution: async ({ projectId, extensionId, connectionId }) => {
      const snapshot = await extensionRuntimeCatalog.get(projectId);
      return snapshot.runtime.connections.find(
        (record) => record.extensionId === extensionId && record.localId === connectionId,
      )?.contribution;
    },
    isExtensionInstalled: async (projectId, extensionId) => {
      if (projectId === null)
        return (await input.installedExtensionSourcesDBService.list()).some(
          (source) => source.extension_id === extensionId,
        );
      return (await extensionService.listProjectExtensionInstances(projectId)).some(
        ({ installedSource }) => installedSource.extension_id === extensionId,
      );
    },
    onCleanupError: (error, context) =>
      apiLogger.error(
        { err: error, event: "extension.connection_cleanup.deferred", ...context },
        "Extension connection cleanup will retry at startup",
      ),
    onRequestComplete: (audit) =>
      apiLogger.info(
        {
          connection_id: audit.connectionId,
          duration_ms: Math.round(audit.durationMs),
          error: audit.error,
          event: "extension.connection.request.completed",
          extension_id: audit.extensionId,
          method: audit.method,
          path: audit.path,
          project_id: audit.projectId,
          response_bytes: audit.responseBytes,
          status: audit.status,
          success: audit.ok,
        },
        "Extension connection request completed",
      ),
  });
