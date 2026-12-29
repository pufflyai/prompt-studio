import {
  defineNavigationItem,
  definePage,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Action, Live, Panel, Table } from "@pstdio/sdk/extensions/components";
import { articlesChanged, readArticles } from "./articles";
import { addArticle, markRead } from "./commands";

export const articleKind = defineResourceKind({
  id: "article",
  label: "Article",
  actions: [{ command: markRead.ref, icon: "check", when: { metadata: { read: false } } }],
});

export const readingList = defineView({
  id: "articles",
  title: "Reading list",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Table
          refreshEvents={[articlesChanged]}
          columns={[
            { id: "title", label: "Title" },
            { id: "url", label: "URL" },
            { id: "read", label: "Read", type: "boolean" },
          ]}
          query={async (ctx) => {
            const articles = await readArticles(ctx.storage);
            return {
              rows: articles.map(({ id, title, url, read }) => ({
                id,
                values: { title, url, read },
                resource: {
                  type: articleKind.id,
                  id,
                  label: title,
                  extensionId: ctx.extensionId,
                  projectId: ctx.projectId,
                  metadata: { read },
                },
              })),
            };
          }}
        />
        <Live refreshEvents={[articlesChanged]}>
          {async (ctx) => {
            const next = (await readArticles(ctx.storage)).find((article) => !article.read);
            if (!next) return null;
            return (
              <Action
                id="open-next"
                label={`Read next: ${next.title}`}
                icon="arrow-up-right"
                open={{ kind: "href", href: next.url }}
              />
            );
          }}
        </Live>
        <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
        <Panel id="sites" title="Sites" icon="globe" side="right" defaultOpen size={{ defaultPx: 260, minPx: 180 }}>
          <Table
            refreshEvents={[articlesChanged]}
            columns={[
              { id: "site", label: "Site" },
              { id: "count", label: "Articles", type: "number" },
            ]}
            query={async (ctx) => {
              const counts = new Map<string, number>();
              for (const { url } of await readArticles(ctx.storage)) {
                const site = new URL(url).hostname;
                counts.set(site, (counts.get(site) ?? 0) + 1);
              }
              return { rows: [...counts].map(([site, count]) => ({ id: site, values: { site, count } })) };
            }}
          />
        </Panel>
      </>
    ),
  },
});

export const readingPage = definePage({
  id: "reading-list",
  title: "Reading list",
  path: "reading-list",
  icon: "book-open",
  mode: workbenchModes.project,
  view: readingList.ref,
});

export const readingNavigation = defineNavigationItem({
  id: "reading-list",
  label: "Reading list",
  icon: "book-open",
  owner: workbenchModes.project,
  action: { kind: "page", page: readingPage.ref },
});
