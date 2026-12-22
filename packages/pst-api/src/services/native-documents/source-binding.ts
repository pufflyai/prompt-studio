import { createHash } from "node:crypto";
import { posix } from "node:path";
import { createNativeSourceKey, type NativeDocumentSource } from "pst-api-contracts";
import {
  canonicalStoragePath,
  historicalContributionId,
  historicalStoragePath,
} from "pst-api-contracts/extension-host";
import { canonicalRuntimeId, createWorkspaceFilesMount, normalizeMountRelativePath } from "pst-extensions";
import { type StorageOwner, StorageRevisionChangedError } from "pst-sync";
import { storageRecordId } from "pst-sync/records";
import { hasTextSourceImport, importTextSource, readTextDocumentSeed } from "pst-sync/text";
import { resolveWorkspaceFilesPath } from "../../features/extensions/command-environment/workspace-files";
import { WorkspaceTargetUnavailableError } from "../../features/extensions/command-environment/workspace-target";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { legacyStorage } from "../../features/legacy-storage";
import { ProjectFolderMissingError } from "../../features/projects/project-folder-missing";
import { resolveArtifactField } from "./../records-native/artifact-source";
import { resolveBlobField } from "./../records-native/blob-source";
import { resolveRecordField } from "../records-native/source";
import { fileRecordId } from "../shared-files/file-tree";
import { workspaceFileObservationKey } from "../shared-files/observed-file-mount";
import { withStorageObservation } from "../shared-files/storage-observation";
import { validateLoadedRecordSource } from "./loaded-record-source";
import { NativeDocumentSourceError } from "./source-error";

const unavailable = (message: string) =>
  new NativeDocumentSourceError(404, "native_document_source_unavailable", message);
const workspaceRoot = async (deps: ExtensionsRouteDeps, projectId: string, workspaceId?: string) => {
  try {
    return await resolveWorkspaceFilesPath(deps, { projectId, workspaceId }, "read");
  } catch (error) {
    if (error instanceof WorkspaceTargetUnavailableError || error instanceof ProjectFolderMissingError)
      throw unavailable(error.message);
    throw error;
  }
};
const readWorkspaceSource = async (root: string, path: string) => {
  try {
    return await createWorkspaceFilesMount(root).readBytes(canonicalStoragePath(path));
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "EISDIR" || code === "EACCES")
      throw unavailable("The shared workspace file is unavailable");
    throw error;
  }
};

const resolveNativeDeclaration = async (
  deps: ExtensionsRouteDeps,
  owner: StorageOwner,
  source: NativeDocumentSource,
) => {
  if (source.kind === "record")
    return {
      documentKey: createNativeSourceKey(["record", source.recordId, source.field]),
      recordId: source.recordId,
      field: source.field,
    };
  if (source.kind === "collection") {
    const recordId = storageRecordId(["project", owner.workbenchId, "collection", source.collection], source.id);
    const field = `/value${source.field}`;
    return { documentKey: createNativeSourceKey(["record", recordId, field]), recordId, field };
  }
  if (source.kind === "blob")
    return {
      documentKey: createNativeSourceKey(["blob", source.identity]),
      recordId: storageRecordId(["blob-file"], source.id),
    };
  if (source.kind === "workspace") {
    const path = historicalStoragePath(normalizeMountRelativePath(source.path));
    return {
      documentKey: createNativeSourceKey(
        source.workspaceId ? ["workspace", source.workspaceId, path] : ["workspace", path],
      ),
    };
  }
  const snapshot = await deps.extensionRuntimeCatalog.get(owner.workbenchId);
  const mount = snapshot.runtime.artifactMounts.find(
    (mount) =>
      mount.extensionId === owner.extensionId &&
      (mount.id === canonicalRuntimeId(snapshot.runtime, source.mount) || mount.localId === source.mount),
  );
  if (!mount) throw unavailable("The declared text source mount is unavailable");
  const path = posix.join(mount.relativePath, normalizeMountRelativePath(source.path));
  return {
    documentKey: createNativeSourceKey([
      "artifact",
      historicalContributionId({ extensionId: mount.extensionId, kind: "artifact-mount", id: mount.localId }) ??
        mount.id,
      source.identity,
    ]),
    recordId: fileRecordId(path),
  };
};

export const resolveNativeSource = async (
  deps: ExtensionsRouteDeps,
  owner: StorageOwner,
  source: NativeDocumentSource,
  observation?: { content: string; versions: Record<string, string> },
) => {
  const address = await resolveNativeDeclaration(deps, owner, source);
  if (deps.extensionApiMode?.storage === "records" && source.kind === "artifact" && address.recordId)
    return resolveArtifactField(deps, owner, source, address.recordId, address.documentKey, observation?.content);
  if (deps.extensionApiMode?.storage === "records" && source.kind === "blob")
    return resolveBlobField(deps, owner, address.documentKey, source.id, observation?.content);
  if (deps.extensionApiMode?.storage === "records" && address.recordId && "field" in address && address.field)
    return resolveRecordField(
      deps.recordsService,
      owner,
      {
        ...address,
        recordId: address.recordId,
        field: address.field,
      },
      observation,
    );
  if (address.recordId === undefined)
    return { ...address, backingRecordId: null, lifetime: "initial", generation: undefined };
  const resolved: { documentKey: string; lifetime: string; generation?: string } = await legacyStorage(
    deps,
  ).resolveNativeRecordAddress(owner, {
    recordId: address.recordId,
    documentKey: address.documentKey,
    ...("field" in address && address.field ? { field: address.field } : {}),
  });
  return { ...address, ...resolved, backingRecordId: address.recordId, sourceKey: address.documentKey };
};

export const resolveNativeLoadedSource = async (
  deps: ExtensionsRouteDeps,
  input: {
    owner: StorageOwner;
    source: NativeDocumentSource;
    content: string;
    versions: Record<string, string>;
  },
) => {
  const address = await resolveNativeSource(deps, input.owner, input.source, input);
  if ("fileStorageVersions" in address) return { ...address, copy: undefined };
  let copy: { projectionKey: string; content: string } | undefined;
  if (input.source.kind === "workspace") {
    const root = await workspaceRoot(deps, input.owner.workbenchId, input.source.workspaceId);
    const projectionKey = workspaceFileObservationKey(root, input.source.path);
    const bytes = await readWorkspaceSource(root, input.source.path);
    const revision = createHash("sha256").update(bytes).digest("hex");
    if (input.versions[projectionKey] !== revision) throw new StorageRevisionChangedError();
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);
    } catch {
      throw new NativeDocumentSourceError(
        400,
        "native_document_source_invalid",
        "The shared workspace file is not valid UTF-8",
      );
    }
    if (content !== input.content)
      throw new NativeDocumentSourceError(
        400,
        "native_document_source_invalid",
        "A shared Markdown view must load its full declared source",
      );
    copy = { projectionKey, content };
  }
  const fileStorageVersions =
    address.recordId === undefined
      ? input.versions
      : await validateLoadedRecordSource(legacyStorage(deps), {
          ...address,
          recordId: address.recordId,
          owner: input.owner,
          content: input.content,
          versions: input.versions,
        });
  return {
    documentKey: address.documentKey,
    backingRecordId: address.backingRecordId,
    lifetime: address.lifetime,
    generation: address.generation,
    copy,
    fileStorageVersions,
  };
};

export const initializeNativeSource = async (
  deps: ExtensionsRouteDeps,
  loaded: {
    owner: StorageOwner;
    documentKey: string;
    content: { content?: string; documentSource?: NativeDocumentSource };
    fileStorageVersions: Record<string, string>;
  },
) => {
  const source = loaded.content.documentSource;
  if (!source) throw new Error("This view has no declared text source");
  const address = await resolveNativeSource(deps, loaded.owner, source);
  if (address.documentKey !== loaded.documentKey) throw new Error("The view changed its declared text source");
  const text = legacyStorage(deps).openNativeTextDocument({
    owner: loaded.owner,
    fileId: address.documentKey,
  });
  if (source.kind === "workspace") {
    await text.store.transaction(loaded.owner, async ({ document }) => {
      if (hasTextSourceImport(document, address.documentKey)) await readTextDocumentSeed(document);
      else await importTextSource(document, address.documentKey, loaded.content.content ?? "");
    });
  } else if (address.recordId !== undefined) {
    const storage = await legacyStorage(deps).open({ owner: loaded.owner });
    const observed = await withStorageObservation(loaded.fileStorageVersions, () =>
      storage.records.bindText({ ...address, recordId: address.recordId, content: loaded.content.content ?? "" }),
    );
    loaded.fileStorageVersions = { ...loaded.fileStorageVersions, ...observed.versions };
    await text.read();
  }
};
