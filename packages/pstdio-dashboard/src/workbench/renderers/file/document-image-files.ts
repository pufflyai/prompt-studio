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

const imageSource = /^pstdio-image:([a-z0-9][a-z0-9_.-]*)\/([a-f0-9-]{36})$/i;

export const documentImageFiles = (owner: DocumentImageOwner) => {
  const { projectId, extensionId, resourceId } = owner;
  const extensionsPath = `/v1/projects/${encodeURIComponent(projectId)}/extensions`;
  return {
    async upload(file) {
      const files = getApiClient().extensions.files;
      const uploaded = await files.upload(projectId, extensionId, {
        name: file.name,
        data: await file.arrayBuffer(),
        mimeType: file.type,
        scope: { type: "resource", id: resourceId },
      });
      return {
        source: `pstdio-image:${extensionId}/${uploaded.id}`,
        discard: () => files.delete(projectId, extensionId, uploaded.id),
      };
    },
    async read(source, signal) {
      const match = imageSource.exec(source);
      if (!match) return null;
      const [, fileOwner, fileId] = match;
      return fetchApiFileBlob(`${extensionsPath}/${encodeURIComponent(fileOwner!)}/files/${fileId}/content`, signal);
    },
  } satisfies NonNullable<MarkdownEditorProps["imageFiles"]>;
};
