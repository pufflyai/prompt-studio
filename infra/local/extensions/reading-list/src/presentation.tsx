import {
  Action,
  Filters,
  Live,
  NavigationAction,
  Panel,
  renderView,
  Section,
  Spacer,
} from "@pstdio/sdk/extensions/components";
import { articleKind, articlesChanged, readArticles } from "./articles";
import { addArticle, markRead } from "./commands";
import { articleTable, siteTable } from "./views";

export const readingList = renderView(articleTable, (body) => (
  <>
    <Filters />
    <Spacer />
    <Live refreshEvents={[articlesChanged]}>
      {async (ctx) => {
        const next = (await readArticles(ctx.storage)).find((article) => !article.read);
        if (!next) return null;
        return (
          <Section id="next">
            <NavigationAction
              id="open-next"
              label={`Read next: ${next.title}`}
              icon="arrow-up-right"
              action={{ kind: "href", href: next.url }}
            />
          </Section>
        );
      }}
    </Live>
    <Action subject="view" variant="primary" command={addArticle.ref} icon="plus" />
    <Action subject={articleKind.ref} command={markRead.ref} icon="check" when={{ metadata: { read: false } }} />
    <Panel id="sites" view={siteTable.ref} side="right" defaultOpen size={{ defaultPx: 260, minPx: 180 }} />
    {body}
  </>
));
