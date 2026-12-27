import { projectRecordId } from "@pstdio/sdk/data";
import { defineCommand, params } from "@pstdio/sdk/extensions";
import { type Article, articlesChanged } from "./articles";

export const addArticle = defineCommand({
  id: "add",
  title: "Add article",
  cli: true,
  params: {
    title: params.text({ label: "Title", required: true }),
    url: params.text({ label: "URL", required: true }),
  },
  async run(ctx, { title, url }) {
    const address = new URL(url);
    if (address.protocol !== "http:" && address.protocol !== "https:") {
      throw new Error("Enter an HTTP or HTTPS article URL.");
    }
    const article: Article = { id: ctx.storage.records.ids.create(), title, url: address.href, read: false };
    const id = projectRecordId(ctx.projectId, article.id);
    const result = await ctx.storage.records.commit({
      operationId: ctx.storage.records.ids.create(),
      localGuards: [{ id, at: null }],
      edits: [{ kind: "article", id, replace: article }],
    });
    if (result.state === "refused") throw new Error("Could not save this article.");
    await ctx.events.emit(articlesChanged, { ids: [article.id] });
    return article;
  },
});

export const markRead = defineCommand({
  id: "mark-read",
  title: "Mark as read",
  cli: true,
  params: {
    // The host fills this in from the article whose menu was used.
    articleId: params.text({ label: "Article ID", required: true, resolvedFrom: "resource" }),
  },
  async run(ctx, { articleId }) {
    const recordId = projectRecordId(ctx.projectId, articleId);
    const record = await ctx.storage.records.get(recordId);
    if (record?.kind !== "article") throw new Error(`Article not found: ${articleId}`);
    const result = await ctx.storage.records.commit({
      operationId: ctx.storage.records.ids.create(),
      observed: record.at,
      conditional: true,
      edits: [{ kind: "article", id: recordId, set: { "/read": true } }],
    });
    if (result.state === "refused") throw new Error("The article changed. Refresh and try again.");
    await ctx.events.emit(articlesChanged, { ids: [articleId] });
    return { id: articleId, read: true };
  },
});
