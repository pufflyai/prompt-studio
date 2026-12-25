import { type NativeDocumentSource, type NativeTextTarget, resolveFileRendererPresentation } from "pst-api-contracts";
import type { StorageOwner } from "pst-sync";
import type { ExtensionsRouteDeps } from "../../features/extensions/deps";
import { ArtifactObservationChanged } from "../records-native/artifact-source";
import { resolveWorkspaceField } from "../records-native/workspace-source";
import { withStorageObservation } from "../shared-files/storage-observation";
import { resolveNativeFilePresentation } from "./file-source";
import { resolveNativeLoadedSource, resolveNativeSource } from "./source-binding";
import { NativeDocumentSourceError } from "./source-error";
import { isRecordFieldSource } from "./source-kind";
import { type ProviderTarget, projectTextSource, resolveTextProvider } from "./source-provider";

/** Authority checks need source identity and access, independent of a physical load observation. */
export type NativeSourceAccess = Pick<
  Awaited<ReturnType<typeof resolveNativeTextAccess>>,
  "owner" | "documentKey" | "lifetime" | "generation" | "content" | "projectionTarget"
> & { backingRecordId?: string | null; verifiedRecordField?: boolean };

// Record fields have a single storage authority. Its revision and full bytes can be
// checked against this handler invocation without taking the physical-file projection queue.
interface Verification {
  verifyRecordField?: boolean;
  workspaceBinding?: string;
}
const accessBinding = async (
  deps: ExtensionsRouteDeps,
  input: { owner: StorageOwner; source: NativeDocumentSource; content: string; versions: Record<string, string> },
  target: NativeTextTarget,
  { verifyRecordField, workspaceBinding }: Verification,
) => {
  if (input.source.kind === "workspace" && deps.extensionApiMode?.storage === "records") {
    const loaded = await resolveNativeLoadedSource(deps, input);
    const bound = await resolveWorkspaceField(deps, {
      ...input,
      source: input.source,
      documentKey: loaded.documentKey,
      workspaceBinding,
      target,
    });
    return { ...bound, verifiedRecordField: true };
  }
  if (input.source.kind === "artifact" && deps.extensionApiMode?.storage === "records" && "textDocument" in target) {
    const loaded = await resolveNativeLoadedSource(deps, input);
    const file = "fileProjection" in loaded ? loaded.fileProjection : undefined;
    if (!file)
      throw new NativeDocumentSourceError(409, "native_document_source_unavailable", "Missing file projection");
    return {
      ...loaded,
      verifiedRecordField: true,
      fileProjection: {
        content: file.content,
        async project(signal: AbortSignal, publish = true) {
          signal.throwIfAborted();
          // Carry the exact revision read for this callback into its writes.
          const { value: content, versions } = await withStorageObservation({}, async () => file.project(signal));
          if (!publish || typeof content !== "string") return;
          signal.throwIfAborted();
          await projectTextSource(deps, {
            ...target,
            projectId: input.owner.workbenchId,
            signal,
            content,
            fileStorageVersions: versions,
          });
        },
      },
    };
  }
  return (verifyRecordField && isRecordFieldSource(input.source)) ||
    ((input.source.kind === "blob" || input.source.kind === "artifact") && deps.extensionApiMode?.storage === "records")
    ? { ...(await resolveNativeLoadedSource(deps, input)), verifiedRecordField: true }
    : resolveNativeSource(deps, input.owner, input.source);
};

const resolveProviderAccess = async (deps: ExtensionsRouteDeps, input: ProviderTarget, verification: Verification) => {
  const { resolved, owner, fileStorageVersions } = await resolveTextProvider(deps, input);
  return {
    ...(await accessBinding(
      deps,
      { owner, source: resolved.source, content: resolved.content, versions: fileStorageVersions },
      { extensionId: input.extensionId, textDocument: input.textDocument },
      verification,
    )),
    owner,
    content: { content: resolved.content, editable: resolved.editable, documentSource: resolved.source },
    projectionTarget: { extensionId: input.extensionId, textDocument: input.textDocument },
  };
};

/** Recheck domain access and identity without importing a physical byte observation into the text authority. */
const readNativeTextAccess = async (
  deps: ExtensionsRouteDeps,
  input: NativeTextTarget & Verification & { projectId: string; signal?: AbortSignal },
) => {
  if ("textDocument" in input) return resolveProviderAccess(deps, input, input);
  const { view, save, content, fileStorageVersions } = await resolveNativeFilePresentation(deps, input);
  if (content.textDocument) {
    if (content.documentSource)
      throw new NativeDocumentSourceError(
        400,
        "native_document_source_invalid",
        "A file view must declare only one text source",
      );
    const loaded = await resolveProviderAccess(
      deps,
      {
        projectId: input.projectId,
        signal: input.signal,
        extensionId: view.extensionId,
        textDocument: content.textDocument,
      },
      input,
    );
    return {
      ...loaded,
      content: {
        ...content,
        ...loaded.content,
        editable: content.editable !== false && loaded.content.editable !== false,
      },
    };
  }
  const presentation = resolveFileRendererPresentation(content, Boolean(save));
  if (presentation.kind !== "markdown" || !save || !content.documentSource)
    throw new NativeDocumentSourceError(400, "native_document_not_editable", "This file view does not use shared text");
  const owner = { workbenchId: input.projectId, extensionId: view.extensionId };
  return {
    ...(await accessBinding(
      deps,
      { owner, source: content.documentSource, content: content.content ?? "", versions: fileStorageVersions },
      { fileRendererId: input.fileRendererId, resource: input.resource, pageParams: input.pageParams },
      {
        verifyRecordField: input.verifyRecordField && presentation.isEditable,
        workspaceBinding: input.workspaceBinding,
      },
    )),
    owner,
    content,
    projectionTarget: { fileRendererId: input.fileRendererId, resource: input.resource, pageParams: input.pageParams },
  };
};

export const resolveNativeTextAccess = async (
  deps: ExtensionsRouteDeps,
  input: Parameters<typeof readNativeTextAccess>[1],
) => {
  try {
    return await readNativeTextAccess(deps, input);
  } catch (error) {
    if (!(error instanceof ArtifactObservationChanged)) throw error;
    input.signal?.throwIfAborted();
    // Read the provider once more with fresh permissions. Never replay a user's edit.
    return readNativeTextAccess(deps, input);
  }
};
