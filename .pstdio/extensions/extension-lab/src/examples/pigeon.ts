import { defineExtension, defineNavigationItem } from "@pstdio/sdk/extensions";
import { definePageExample, webview } from "../definition";
import { pigeonReader } from "../pigeon-refs";

const views = [
  webview("pigeon-inbox", "Inbox"),
  webview("pigeon-reader", "Message"),
  webview("pigeon-folders", "Mailboxes"),
  webview("pigeon-status", "Unread mail"),
];
export const example = definePageExample({
  name: "pigeon",
  label: "Pigeon",
  icon: "Feather",
  primary: views[0].ref,
  params: { selection: { type: "string" } },
  regions: ["main", "side"],
  chrome: { nav: false, sidenav: views[2].ref, activity: false, status: views[3].ref },
  regionSettings: {
    sidenav: { size: { defaultPx: 156, minPx: 124, maxPx: 230 }, canClose: false },
    side: { size: { defaultPx: 420, minPx: 250 }, showHeader: false },
  },
  slots: [
    {
      id: pigeonReader.id,
      region: "side",
      item: {
        kind: "view",
        view: views[1].ref,
        presence: "open",
      },
    },
  ],
});
const { ref: _ref, ...launcher } = example.navigation;
const navigation = defineNavigationItem({
  ...launcher,
  action: {
    kind: "compound",
    targets: [
      { kind: "page", page: example.page.ref },
      { kind: "panel", panel: pigeonReader },
    ],
  },
});
export default defineExtension({
  modes: [example.mode],
  themes: [example.theme],
  resourceKinds: [example.resourceKind],
  pages: [example.page],
  views: [...views],
  navigationItems: [navigation],
});
