import type { CommandExecuteRequest, CommandExecutionResult } from "@pstdio/sdk/api";
import type { NativeDocumentsClient, TextEditingTransportClient } from "@pstdio/sdk/client";
import { resourceKey } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
import type {
  Disposable,
  FileRendererContent,
  FileRendererRefreshEnvelope,
  FileRendererRefreshOrigin,
  ResourceRef,
  WorkbenchModuleContext,
} from "../../model";
import { createNativeDocumentSession } from "../../model/native-documents/native-document-session";
import { createNativeTextPresentation } from "../bridge/native-text-presentation";
import { unwrapCommandValue } from "../host/command-response";
import type { InternalWorkbenchExtensionMetadata as WorkbenchExtensionMetadata } from "../host/internal-workbench-extension-metadata";
import { executeWorkbenchExtensionCommandResponse } from "../host/workbench-extension-command";
import { attachFileStorageVersions, fileStorageVersions } from "./file-storage-versions";
import { viewComposition } from "./view-content";

type FileRendererRecord = NonNullable<WorkbenchExtensionMetadata["fileRenderers"]>[number];
export interface RegisterWorkbenchExtensionFileRenderersInput {
  executeCommand(commandId: string, body: CommandExecuteRequest, signal?: AbortSignal): Promise<unknown> | unknown;
  metadata: WorkbenchExtensionMetadata;
  projectId: string;
  workbench: WorkbenchModuleContext;
  nativeDocuments?: NativeDocumentsClient;
  textEditing?: TextEditingTransportClient;
  openWorkspaceMedia?: NonNullable<FileRendererContent["workspaceMedia"]>["open"];
  createDocumentImageFiles?(owner: {
    projectId: string;
    extensionId: string;
    resourceId: string;
  }): FileRendererContent["imageFiles"];
}

const slotContext = (input: { projectId: string; rendererId: string; resource?: ResourceRef }) => ({
  id: input.rendererId,
  kind: "renderer" as const,
  context: {
    projectId: input.projectId,
    ...(input.resource ? { resourceType: input.resource.type, resourceId: input.resource.id } : {}),
  },
});
const executeFileCommand = async (
  input: RegisterWorkbenchExtensionFileRenderersInput,
  rendererId: string,
  commandId: string,
  resource: ResourceRef | undefined,
  extra: Record<string, unknown> = {},
  metadata?: CommandExecuteRequest["metadata"],
  signal?: AbortSignal,
  pageParams?: import("@pstdio/sdk/extensions").PageParams,
) => {
  const ext = resource;
  return executeWorkbenchExtensionCommandResponse(input, commandId, {
    params: {
      renderer: {
        rendererId,
        ...(pageParams ? { pageParams } : {}),
        projectId: input.projectId,
        ...(ext ? { resource: ext } : {}),
        invocation: { placement: "visible" },
      },
      ...extra,
    },
    resource: ext,
    signal,
    slot: slotContext({ projectId: input.projectId, rendererId, resource: ext }),
    ...(metadata ? { metadata } : {}),
  });
};
const revisionFromValue = (value: unknown) => {
  if (!value || typeof value !== "object") return undefined;
  const revision = (
    value as {
      revision?: unknown;
    }
  ).revision;
  return typeof revision === "string" ? revision : undefined;
};
export const fileRendererRefreshEnvelopeFromCommand = (
  body: CommandExecuteRequest,
  response: CommandExecutionResult,
): FileRendererRefreshEnvelope | undefined => {
  const metadata = body.metadata;
  const origin = metadata?.fileRendererOrigin;
  if (!origin || typeof origin !== "object") return undefined;
  const candidate = origin as Partial<FileRendererRefreshOrigin>;
  if (
    typeof candidate.rendererId !== "string" ||
    typeof candidate.instanceId !== "string" ||
    typeof candidate.operationId !== "string"
  ) {
    return undefined;
  }
  const resourceKey = metadata?.fileRendererResourceKey;
  const revision = response.outcome.ok ? revisionFromValue(response.outcome.value) : undefined;
  return {
    origin: {
      rendererId: candidate.rendererId,
      instanceId: candidate.instanceId,
      operationId: candidate.operationId,
    },
    ...(typeof resourceKey === "string" ? { resourceKey } : {}),
    ...(revision ? { revision } : {}),
  };
};
const registerFileRenderer = (input: RegisterWorkbenchExtensionFileRenderersInput, record: FileRendererRecord) => {
  const client = input.nativeDocuments;
  return input.workbench.views.registerView(
    {
      id: record.id,
      ...viewComposition(record),
      header: record.headerViewId ? { viewId: record.headerViewId } : undefined,
      title: text(record.title, record.id),
      icon: record.icon,
      body: {
        kind: "file",
        queryScope: { projectId: input.projectId, extensionId: record.extensionId },
        resourceKind: record.resourceKind,
        saveMode: record.saveMode,
        documentMetadataKey: record.document?.metadataKey,
        documentKey: record.document
          ? (resource) =>
              JSON.stringify([resourceKey(resource), resource?.metadata?.[record.document!.metadataKey] ?? null])
          : undefined,
        connectText: input.textEditing
          ? (presentation, pageParams) =>
              createNativeTextPresentation({
                workbench: presentation.workbench,
                placement: presentation.instance,
                projectId: input.projectId,
                textEditing: input.textEditing!,
                textTarget: { fileRendererId: record.id, resource: presentation.instance.resource, pageParams },
              })
          : undefined,
        connectDocument:
          client && record.saveHandlerId
            ? (resource, pageParams) =>
                createNativeDocumentSession({
                  client,
                  projectId: input.projectId,
                  target: { fileRendererId: record.id, resource, pageParams },
                })
            : undefined,
        load: async (resource, signal, pageParams) => {
          const result = await executeFileCommand(
            input,
            record.id,
            record.loadHandlerId,
            resource,
            {},
            { fileStorageVersions: {} },
            signal,
            pageParams,
          );
          const content = (unwrapCommandValue(result) ?? {}) as FileRendererContent;
          const imageFiles =
            content.textDocument && resource
              ? input.createDocumentImageFiles?.({
                  projectId: input.projectId,
                  extensionId: record.extensionId,
                  resourceId: resource.id,
                })
              : undefined;
          const workspaceMedia =
            input.openWorkspaceMedia &&
            resource?.type === "workspace" &&
            resource.extensionId === "pstdio" &&
            resource.projectId === input.projectId &&
            content.filePath &&
            content.filePath === resource.metadata?.workspaceFilePath
              ? { id: resource.id, open: input.openWorkspaceMedia }
              : undefined;
          return attachFileStorageVersions({ ...content, imageFiles, workspaceMedia }, result);
        },
        save: record.saveHandlerId
          ? async (resource, content, origin, loaded, signal) => {
              const result = await executeFileCommand(
                input,
                record.id,
                record.saveHandlerId as string,
                resource,
                { content },
                {
                  fileStorageVersions: fileStorageVersions(loaded),
                  ...(origin ? { fileRendererOrigin: origin } : {}),
                  ...(resourceKey(resource) ? { fileRendererResourceKey: resourceKey(resource) } : {}),
                },
                signal,
              );
              const revision = revisionFromValue(unwrapCommandValue(result));
              return attachFileStorageVersions(revision ? { revision } : {}, result);
            }
          : undefined,
      },
    },
    { source: "extension", ownerId: record.extensionId },
  );
};
export const registerWorkbenchExtensionFileRenderers = (input: RegisterWorkbenchExtensionFileRenderersInput) => {
  const disposables: Disposable[] = [];
  for (const record of input.metadata.fileRenderers ?? []) {
    disposables.push(registerFileRenderer(input, record));
  }
  return {
    dispose() {
      for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
    },
  };
};
