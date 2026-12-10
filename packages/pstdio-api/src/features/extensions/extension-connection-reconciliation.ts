import { deleteSecret, reportCleanupError } from "./extension-connection-cleanup";
import type { connectionKey, ExtensionConnectionServiceDeps } from "./extension-connection-service-types";

const reconcileCredentialOwners = async (
  deps: ExtensionConnectionServiceDeps,
  installed: Map<string, Promise<boolean>>,
) => {
  if (!deps.isExtensionInstalled) return;
  // User-data removal can precede host cleanup, so configurations alone cannot
  // identify scoped credentials left behind by an uninstalled extension.
  for await (const owner of deps.connectionsDBService.credentials.projectOwners()) {
    const ownerKey = JSON.stringify([owner.projectId, owner.extensionId]);
    const ownerExists = installed.get(ownerKey) ?? deps.isExtensionInstalled(owner.projectId, owner.extensionId);
    installed.set(ownerKey, ownerExists);
    try {
      if (await ownerExists) continue;
      for (const ref of await deps.connectionsDBService.credentials.removeProjectExtension(
        owner.projectId,
        owner.extensionId,
      )) {
        await deleteSecret(deps, ref, "reconcile_extension_credential");
      }
    } catch (error) {
      await reportCleanupError(deps, error, { operation: "reconcile_extension_credential" });
    }
  }
};

export const reconcileConnections = async (
  deps: ExtensionConnectionServiceDeps,
  remove: (key: ReturnType<typeof connectionKey>) => Promise<boolean>,
) => {
  if (deps.isExtensionInstalled) {
    const configured = await deps.connectionsDBService.listAll();
    const installed = new Map<string, Promise<boolean>>();
    for (const connection of configured) {
      const ownerKey = JSON.stringify([connection.project_id, connection.extension_id]);
      const ownerExists =
        installed.get(ownerKey) ?? deps.isExtensionInstalled(connection.project_id, connection.extension_id);
      installed.set(ownerKey, ownerExists);
      try {
        if (await ownerExists) continue;
        await remove({
          projectId: connection.project_id,
          extensionId: connection.extension_id,
          contributionId: connection.contribution_id,
        });
      } catch (error) {
        await reportCleanupError(deps, error, { operation: "reconcile_extension_connection" });
      }
    }
    await reconcileCredentialOwners(deps, installed);
  }

  for (const secretRef of await deps.secretStore.listRefs()) {
    await deleteSecret(deps, secretRef, "reconcile_orphan_secret");
  }
};
