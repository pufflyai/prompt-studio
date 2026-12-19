import { canonicalExtensionId } from "pstdio-api-contracts/extension-host";
import { parseLinkedFolderRef } from "../features/extensions/linked-folder-source";
import type { ExtensionService } from "./extension-upgrade-service";

export type UpgradeInstance = NonNullable<Awaited<ReturnType<ExtensionService["getProjectExtensionInstance"]>>>;
export const findLocalProvider = async (service: ExtensionService, projectId: string, current: UpgradeInstance) => {
  // A linked folder is the source itself, so there is no separate local copy to choose.
  if (parseLinkedFolderRef(current.installedSource.source_ref)) return undefined;
  if (current.instance.enabled && current.installedSource.source_kind === "local_path") {
    return current;
  }
  if (current.instance.enabled !== false) return undefined;
  const id = canonicalExtensionId(current.installedSource.extension_id);
  return (await service.listProjectExtensionInstances(projectId)).find(
    ({ instance, installedSource }) =>
      instance.enabled &&
      installedSource.source_kind === "local_path" &&
      canonicalExtensionId(installedSource.extension_id) === id,
  );
};
