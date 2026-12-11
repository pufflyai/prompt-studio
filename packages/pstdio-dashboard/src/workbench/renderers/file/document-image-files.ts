import type { QueryScope, ResourceRef } from "@pstdio/sdk/extensions";
import type { MarkdownEditorProps } from "@pstdio/ui/rich-text";
import { getApiClient } from "@/lib/api";
import { fetchApiFileBlob } from "@/lib/api-file-url";
import type { LoadedFile } from "./file-renderer-load-state";

export interface DocumentImageOwner {
  projectId: string;
  extensionId: string;
  resourceId: string;
}

export const getDocumentImageOwner = (file: LoadedFile | null, scope: Partial<QueryScope>, resource?: ResourceRef) => {
  const { projectId, extensionId } = scope;
  if (file?.textDocument && projectId && extensionId && resource) {
    return { projectId, extensionId, resourceId: resource.id };
  }
};

const imageSource = /^pstdio-image:([a-f0-9-]{36})$/i;

export const documentImageFiles = (owner: DocumentImageOwner) => {
  const { projectId, extensionId, resourceId } = owner;
  const path = `/v1/projects/${encodeURIComponent(projectId)}/extensions/${encodeURIComponent(extensionId)}/files`;
  return {
    async upload(file) {
      const uploaded = await getApiClient().extensions.files.upload(projectId, extensionId, {
        name: file.name,
        data: await file.arrayBuffer(),
        mimeType: file.type,
        scope: { type: "resource", id: resourceId },
      });
      return `pstdio-image:${uploaded.id}`;
    },
    async read(source, signal) {
      const fileId = imageSource.exec(source)?.[1];
      return fileId ? fetchApiFileBlob(`${path}/${fileId}/content`, signal) : null;
    },
  } satisfies NonNullable<MarkdownEditorProps["imageFiles"]>;
};
