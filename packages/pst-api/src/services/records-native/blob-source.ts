import { canonicalExtensionId } from "pst-api-contracts/extension-host";
import type { StorageOwner } from "pst-sync";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { resolveFileField } from "./file-field";

const unavailable = () =>
  new NativeDocumentSourceError(409, "source_retired", "The attachment source is no longer available");
export const resolveBlobField = async (
  deps: ExtensionsRouteDeps,
  owner: StorageOwner,
  documentKey: string,
  fileId: string,
  observed?: string,
) => {
  const { extensionFileService: files } = deps;
  if (!("withNativeFile" in files)) throw unavailable();
  const scope = { projectId: owner.workbenchId, ownerId: canonicalExtensionId(owner.extensionId) };
  const target = { project_id: scope.projectId, extension_instance_id: scope.ownerId, file_id: fileId };
  return resolveFileField(deps, owner, documentKey, {
    identity: { field: "blobId", value: fileId },
    observed,
    unavailable,
    withFile: (run) => files.withNativeFile(target, run),
  });
};
