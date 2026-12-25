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
import { resolveRecordField } from "./source";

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
    workspaceBinding?: string;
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
  const recordId = `document:${documentKey}`;
  // An existing grant or peer only needs to verify its binding. The file
  // queue reconciles actual edits. Reading bytes again here could straddle
  // a concurrent save by this same room and reject a valid grant.
  if (input.workspaceBinding !== undefined) {
    if (input.workspaceBinding !== documentKey) throw unavailable();
    const row = await service.forOwner(scope).get(recordId);
    if (row?.kind !== "document" || row.value.workspaceKey !== documentKey || row.value.blobId !== undefined)
      throw unavailable();
    return resolveRecordField(service, owner, { recordId, documentKey, field: "/text" });
  }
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
        const decode = (data: Uint8Array) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(data);
        const write = async (data: Buffer, beforeWrite?: (revision: string) => Promise<void>) => {
          if ((await resolveWorkspaceFilesPath(deps, workspace, "write")) !== root) throw unavailable();
          const expected = projectionDigest(data);
          const saved = await withWorkspaceProjection({ key, hash: expected, beforeWrite }, () =>
            saveNativeMarkdownFile(deps, {
              ...input.target,
              projectId: scope.projectId,
              content: data.toString("utf8"),
              fileStorageVersions: versions,
              signal,
            }),
          );
          if (saved.fileStorageVersions[key] !== expected || projectionDigest(await mount.readBytes(path)) !== expected)
            throw new StorageRevisionChangedError();
        };
        return run({
          root,
          path,
          hash,
          content: decode(bytes),
          write,
          workspace: {
            write,
            async read() {
              signal?.throwIfAborted();
              if ((await resolveWorkspaceFilesPath(deps, workspace, "write")) !== root) throw unavailable();
              return decode(await mount.readBytes(path));
            },
          },
        });
      }),
  });
};
