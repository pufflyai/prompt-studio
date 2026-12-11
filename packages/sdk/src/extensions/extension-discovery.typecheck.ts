import type { ExtensionClient } from "../client/extensions";
import type { ExtensionManagementApi } from "./index";

// Existing consumers retain their Git-only contract unless they opt into PSX.
export const legacyExtensionDiscovery = async (api: ExtensionManagementApi, client: ExtensionClient) => {
  const legacy = await api.list();
  const fromClient = await client.listProject("project");
  for (const row of [...legacy.marketplace, ...fromClient.marketplace]) {
    const kind: "git" = row.origin.kind;
    void kind;
  }
};

export const registryExtensionDiscovery = async (api: ExtensionManagementApi, client: ExtensionClient) => {
  const registry = await api.list({ registryOrigins: true });
  const fromClient = await client.listProject("project", { registryOrigins: true });
  for (const row of [...registry.marketplace, ...fromClient.marketplace]) {
    const kind: "git" | "registry" = row.origin.kind;
    void kind;
    // @ts-expect-error Registry opt-in does not promise a Git repository.
    const legacy: "git" = row.origin.kind;
    void legacy;
  }
};

export const legacyDiscoveryReturnTypes = (
  management: Awaited<ReturnType<ExtensionManagementApi["list"]>>,
  client: Awaited<ReturnType<ExtensionClient["listProject"]>>,
) => {
  for (const row of [...management.marketplace, ...client.marketplace]) {
    const kind: "git" = row.origin.kind;
    void kind;
  }
};
