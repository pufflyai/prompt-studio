import { defineExtension, defineStatusBarItem, defineView, packageAsset, workbenchSlots } from "@pstdio/sdk/extensions";

const observer = defineView({
  id: "observer",
  title: "Counter observer",
  body: { kind: "webview", entry: packageAsset("./view.ts", import.meta.url), capabilities: [] },
});

export default defineExtension({
  views: [observer],
  statusBarItems: [defineStatusBarItem({ id: "observer", view: observer.ref, slot: workbenchSlots.statusBarLeading })],
});
