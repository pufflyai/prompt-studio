import type { ExtensionContextBase } from "@pstdio/sdk/extensions";
import { scribbleDocuments } from "./apps/scribble-data";
import { shownTitle } from "./scribble-title";

type Scope = Pick<ExtensionContextBase, "extensionId" | "projectId">;

export const scribbleDocumentKind = { kind: "resource-kind", id: "scribble.document" } as const;
export const scribbleDocumentPage = { kind: "page", id: "scribble-resource" } as const;
export const scribbleStartPage = { kind: "page", id: "scribble" } as const;
export const scribbleDocumentPath = "scribble/resource";
export const isScribbleSample = (id: string) => scribbleDocuments.some((document) => document.id === id);

/** The metadata lets Actions offer Delete and the right favorites entry without a query. */
export const scribbleResource = (id: string, label: string, favorite: boolean, scope: Scope) => ({
  type: scribbleDocumentKind.id,
  id,
  label: shownTitle(label),
  extensionId: scope.extensionId,
  projectId: scope.projectId,
  metadata: { favorite, sample: isScribbleSample(id) },
});
