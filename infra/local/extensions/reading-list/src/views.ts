import { defineNavigationItem, definePage, defineView, workbenchModes } from "@pstdio/sdk/extensions";
import { articleResource, articlesChanged, readArticles } from "./articles";

export const articleTable = defineView({
  id: "articles",
  title: "Reading list",
  body: {
    kind: "dataTable",
    refreshEvents: [articlesChanged],
    columns: [
      { id: "title", label: "Title" },
      { id: "url", label: "URL" },
      { id: "read", label: "Read", type: "boolean" },
    ],
    async query(ctx) {
      const articles = await readArticles(ctx.storage);
      return {
        rows: articles.map((article) => ({
          id: article.id,
          values: { title: article.title, url: article.url, read: article.read },
          resource: articleResource(article, ctx),
        })),
      };
    },
  },
});

export const siteTable = defineView({
  id: "sites",
  title: "Sites",
  icon: "globe",
  body: {
    kind: "dataTable",
    refreshEvents: [articlesChanged],
    columns: [
      { id: "site", label: "Site" },
      { id: "count", label: "Articles", type: "number" },
    ],
    async query(ctx) {
      const counts = new Map<string, number>();
      for (const { url } of await readArticles(ctx.storage)) {
        const site = new URL(url).hostname;
        counts.set(site, (counts.get(site) ?? 0) + 1);
      }
      return { rows: [...counts].map(([site, count]) => ({ id: site, values: { site, count } })) };
    },
  },
});

export const readingPage = definePage({
  id: "reading-list",
  title: "Reading list",
  path: "reading-list",
  icon: "book-open",
  mode: workbenchModes.project,
  main: { kind: "view", view: articleTable.ref, cardinality: "one" },
  slots: [],
});

export const readingNavigation = defineNavigationItem({
  id: "reading-list",
  label: "Reading list",
  icon: "book-open",
  owner: workbenchModes.project,
  action: { kind: "page", page: readingPage.ref },
});
