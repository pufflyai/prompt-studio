import {
  commandsDiscover,
  defineExtension,
  defineNavigationItem,
  definePage,
  defineView,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { search } from "./contract";

const results = defineView({
  id: "results",
  title: "Release search",
  body: {
    kind: "webview",
    entry: packageAsset("./results.ts", import.meta.url),
    capabilities: [commandsDiscover(search), "commands.execute"],
  },
});
const page = definePage({
  id: "search",
  title: "Release search",
  path: "release-search",
  icon: "Search",
  mode: workbenchModes.project,
  slots: [],
  main: { kind: "view", view: results.ref, cardinality: "one", presentation: "page" },
});
export default defineExtension({
  views: [results],
  pages: [page],
  navigationItems: [
    defineNavigationItem({
      id: "search",
      label: "Release search",
      icon: "Search",
      owner: workbenchModes.project,
      slot: "content",
      group: "Examples",
      action: { kind: "page", page: page.ref },
    }),
  ],
});
