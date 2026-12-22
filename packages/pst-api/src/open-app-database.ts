import { requireLegacyAppDatabaseProvider } from "pst-db/provider";
import type { AppLifecycle } from "./app-contracts";

export const openAppDatabase = async (
  path: string,
  lifecycle: AppLifecycle = {},
  storageRoot?: string,
  onReleasedUpgrade?: () => void,
) => {
  requireLegacyAppDatabaseProvider();
  const { openLegacyAppDatabase } = await import("./open-legacy-app-database");
  return openLegacyAppDatabase(path, lifecycle, storageRoot, onReleasedUpgrade);
};
