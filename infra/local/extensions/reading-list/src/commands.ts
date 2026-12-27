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
    const article: Article = { id: ctx.storage.ids.create(), title, url: address.href, read: false };
    await ctx.storage.records.commit({
      operationId: ctx.storage.ids.create(),
      edits: [{ recordId: ctx.storage.records.id(article.id), replace: article }],
    });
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
    const recordId = ctx.storage.records.id(articleId);
    const record = await ctx.storage.records.read(recordId);
    if (!record.exists || record.deleted) throw new Error(`Article not found: ${articleId}`);
    await ctx.storage.records.commit({
      operationId: ctx.storage.ids.create(),
      edits: [{ recordId, set: { "/read": true } }],
    });
    await ctx.events.emit(articlesChanged, { ids: [articleId] });
    return { id: articleId, read: true };
  },
});
