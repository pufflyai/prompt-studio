import { defineExtension } from "@pstdio/sdk/extensions";
import { addArticle, markRead } from "./src/commands";
import { articleKind, readingList, readingNavigation, readingPage } from "./src/views";

export default defineExtension({
  resourceKinds: [articleKind],
  commands: [addArticle, markRead],
  views: [readingList],
  pages: [readingPage],
  navigationItems: [readingNavigation],
});
