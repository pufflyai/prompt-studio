import { type ExtensionContextBase, type NavigationTarget, params, type ResourceRef } from "@pstdio/sdk/extensions";
import { marmaladeSampleId } from "./marmalade-data";

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;

export const marmaladeDocumentKind = { kind: "resource-kind", id: "marmalade.document" } as const;
export const marmaladeDocumentsPage = { kind: "page", id: "marmalade" } as const;
export const marmaladeDocumentPage = { kind: "page", id: "marmalade-resource" } as const;

/** `sample` travels as metadata so Actions can offer Restore or Delete without a query. */
export const marmaladeResource = (id: string, label: string, scope: Scope) => ({
  type: marmaladeDocumentKind.id,
  id,
  label,
  extensionId: scope.extensionId,
  projectId: scope.projectId,
  metadata: { sample: id === marmaladeSampleId },
});
export const openMarmaladeDocument = (id: string, label: string, scope: Scope) =>
  ({
    kind: "page",
    page: marmaladeDocumentPage,
    resource: marmaladeResource(id, label, scope),
  }) satisfies NavigationTarget;

/** Commands act on the named document, then on the open one, then on the sample. */
export const documentParam = { documentId: params.text() };
export const marmaladeDocumentId = (resource: ResourceRef | undefined, documentId?: string) => {
  if (documentId) return documentId;
  return resource?.type === marmaladeDocumentKind.id ? resource.id : marmaladeSampleId;
};
