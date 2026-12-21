import type { NativeTextTarget } from "pst-api-contracts";
import { canonicalExtensionId, canonicalStoragePath } from "pst-api-contracts/extension-host";
import { createWorkspaceFilesMount } from "pst-extensions";
import { type StorageOwner, StorageRevisionChangedError } from "pst-sync";
import { resolveWorkspaceFilesPath } from "../../features/extensions/command-environment/workspace-files";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { saveNativeMarkdownFile } from "../native-documents/file-source";
import { NativeDocumentSourceError } from "../native-documents/source-error";
import { projectionDigest } from "../record-storage/projection-checkpoint";
import { withWorkspaceProjection, workspaceFileObservationKey } from "../shared-files/observed-file-mount";
import { resolveFileField } from "./file-field";

const unavailable = () =>
  new NativeDocumentSourceError(409, "source_retired", "The workspace file is no longer available");

export const resolveWorkspaceField = async (
  deps: ExtensionsRouteDeps,
  input: {
    owner: StorageOwner;
    documentKey: string;
    source: { path: string; workspaceId?: string };
    target: NativeTextTarget;
    content: string;
    versions: Record<string, string>;
  },
) => {
  const { source, owner, documentKey, versions } = input;
  const service = deps.recordsService;
  if (!service) throw unavailable();
  const scope = { projectId: owner.workbenchId, ownerId: canonicalExtensionId(owner.extensionId) };
  const workspace = { projectId: scope.projectId, workspaceId: source.workspaceId };
  const root = await resolveWorkspaceFilesPath(deps, workspace, "read");
  const path = canonicalStoragePath(source.path);
  const key = workspaceFileObservationKey(root, path);
  if (versions[key] !== projectionDigest(input.content)) throw new StorageRevisionChangedError();
  await service.ensureDocumentKind(scope);
  return resolveFileField(deps, owner, documentKey, {
    identity: { field: "workspaceKey", value: documentKey },
    observed: input.content,
    unavailable,
    withFile: (run, signal) =>
      service.withProjectAdmission(scope.projectId, `workspace-text:${key}`, async () => {
        signal?.throwIfAborted();
        if ((await resolveWorkspaceFilesPath(deps, workspace, "read")) !== root) throw unavailable();
        const mount = createWorkspaceFilesMount(root, { signal });
        const bytes = await mount.readBytes(path);
        const hash = projectionDigest(bytes);
        if (versions[key] !== hash) throw new StorageRevisionChangedError();
        return run({
          root,
          path,
          hash,
          content: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
          async write(data) {
            if ((await resolveWorkspaceFilesPath(deps, workspace, "write")) !== root) throw unavailable();
            const expected = projectionDigest(data);
            const saved = await withWorkspaceProjection(key, expected, () =>
              saveNativeMarkdownFile(deps, {
                ...input.target,
                projectId: scope.projectId,
                content: data.toString("utf8"),
                fileStorageVersions: versions,
                signal,
              }),
            );
            if (
              saved.fileStorageVersions[key] !== expected ||
              projectionDigest(await mount.readBytes(path)) !== expected
            )
              throw new StorageRevisionChangedError();
          },
        });
      }),
  });
};
