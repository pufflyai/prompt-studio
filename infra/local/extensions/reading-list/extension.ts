import { defineExtension } from "@pstdio/sdk/extensions";
import { articleKind } from "./src/articles";
import { addArticle, markRead } from "./src/commands";
import { readingList } from "./src/presentation";
import { readingNavigation, readingPage, siteTable } from "./src/views";

export default defineExtension({
  storage: { kinds: { article: { upgrade: { kv: true }, text: ["/title", "/url"] } } },
  resourceKinds: [articleKind],
  commands: [addArticle, markRead],
  views: [readingList, siteTable],
  pages: [readingPage],
  navigationItems: [readingNavigation],
});
