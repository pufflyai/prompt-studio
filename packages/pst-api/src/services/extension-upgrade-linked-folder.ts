import type { InstallExtensionSourceInput } from "../features/extensions/install-extension-source";
import { linkedFolderChanged, parseLinkedFolderRef } from "../features/extensions/linked-folder-source";
import type { UpgradeDestination } from "./extension-upgrade-input";
import { ExtensionUpgradeUnavailableError } from "./extension-upgrade-unavailable-error";

/** Reinstalls a linked source from its folder. Returns nothing for every other source. */
export const linkedFolderUpgradeInput = async (
  source: { id: string; install_name: string; source_ref: string | null },
  service: { assertInstalledSourceChoice(installedSourceId: string): Promise<unknown> },
  destination: () => Promise<UpgradeDestination>,
): Promise<InstallExtensionSourceInput | undefined> => {
  const linked = parseLinkedFolderRef(source.source_ref);
  if (!linked) return;
  await service.assertInstalledSourceChoice(source.id);
  if (!(await linkedFolderChanged(linked)))
    throw new ExtensionUpgradeUnavailableError("The linked folder has no changes to install.");
  // The host's copy follows the folder: the previous copy is kept as a backup instead of merged with it.
  const { upgradeBase: _, ...target } = await destination();
  return {
    ...target,
    source: linked.path,
    linkFolder: true,
    installName: source.install_name,
    force: true,
    retainBackup: true,
  };
};
