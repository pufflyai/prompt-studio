import {
  defineResourceKind,
  type ExtensionContextBase,
  type ExtensionStorageApi,
  eventRef,
} from "@pstdio/sdk/extensions";

export type Article = { id: string; title: string; url: string; read: boolean };

export const articlesChanged = eventRef<{ ids: string[] }>({ extensionId: "acme.reading-list", id: "changed" });
export const articleKind = defineResourceKind({ id: "article", label: "Article" });

export async function readArticles(storage: ExtensionStorageApi) {
  const records = await storage.records.list();
  return records.map((record) => record.value as Article);
}

// Actions check this metadata, so they can follow the article without a query of their own.
export const articleResource = (article: Article, ctx: Pick<ExtensionContextBase, "extensionId" | "projectId">) => ({
  type: articleKind.id,
  id: article.id,
  label: article.title,
  extensionId: ctx.extensionId,
  projectId: ctx.projectId,
  metadata: { read: article.read },
});
