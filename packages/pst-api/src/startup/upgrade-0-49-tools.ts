import { basename, dirname, join, resolve } from "node:path";
import type { ExtensionApiMode } from "pstdio-api-contracts/extension-host";
import type { createInstalledExtensionSourcesDBService } from "pstdio-db";
import { parseRegistrySourceRef } from "pstdio-extensions/distribution";
import { resolvePstdioHome } from "pstdio-paths";
import { hashExtensionSourceAsync } from "../features/extensions/extension-runtime";
import { compatibilityError } from "../features/extensions/project-extension-instance";
import type { createExtensionUpgradeService } from "../services/extension-upgrade-service";

const pending = {
  scope: "global",
  scope_id: "global",
  extension_id: "",
  key: "upgrade_0_49_first_party_tools",
} as const;
type Source = NonNullable<Awaited<ReturnType<ReturnType<typeof createInstalledExtensionSourcesDBService>["get"]>>>;

/** Historical migration only: preserve the recorded origin and edited source. */
export async function upgrade049Tools(
  preferences: {
    get(key: typeof pending): Promise<{ value: unknown } | null | undefined>;
    remove(key: typeof pending): Promise<unknown>;
  },
  sources: Pick<ReturnType<typeof createInstalledExtensionSourcesDBService>, "get">,
  service: Pick<ReturnType<typeof createExtensionUpgradeService>, "upgradeInstalled" | "registry" | "releaseRef">,
  extensionApiMode: ExtensionApiMode,
) {
  const row = await preferences.get(pending);
  if (!row) return;
  if (!Array.isArray(row.value) || !row.value.every((id) => typeof id === "string"))
    throw new Error("Invalid 0.49 tool upgrade list");
  const upgrade = async (source: Source) => {
    if (!compatibilityError(source, { extensionApiMode })) return;
    const recorded = parseRegistrySourceRef(source.source_ref);
    if (
      source.source_kind !== "registry" ||
      !recorded ||
      recorded.registry !== service.registry ||
      recorded.id !== source.extension_id
    )
      return;
    if (!service.releaseRef) throw new Error("A release source is required to upgrade historical tools");
    const parent = dirname(resolve(source.source_path));
    const global = join(resolvePstdioHome({ env: process.env }), "extensions");
    if (parent !== global && (basename(parent) !== "extensions" || basename(dirname(parent)) !== ".pstdio")) return;
    if (!source.source_hash || (await hashExtensionSourceAsync(source.source_path)) !== source.source_hash) return;
    const result = await service.upgradeInstalled(source, parent === global ? undefined : dirname(dirname(parent)));
    if (compatibilityError(result.installedSource, { extensionApiMode }))
      throw new Error(`Updated tool is still incompatible: ${source.extension_id}`);
  };
  // The preparation worker pool schedules bounded installs. Keep it fed while earlier
  // tools register and dispose of their previous sources.
  const results = await Promise.allSettled(
    row.value.map(async (id) => {
      const source = await sources.get(id);
      if (source) await upgrade(source);
    }),
  );
  const failed = results.find((r) => r.status === "rejected");
  if (failed?.status === "rejected") throw failed.reason;
  await preferences.remove(pending);
}
