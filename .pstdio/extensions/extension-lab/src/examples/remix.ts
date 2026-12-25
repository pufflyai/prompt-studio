import { defineExtension, defineNavigationItem, definePage, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { advanceIssue } from "../remix/source";
import { remixPages, remixPageViews, remixViews } from "../remix/views";

const pages = remixPages.map(({ id, label, icon }, index) =>
  definePage({
    id,
    title: l10n(`pages.${id}`, index ? label : "Remix"),
    icon,
    path: id.replace("-", "/"),
    mode: workbenchModes.project,
    ...(index ? { parent: { kind: "page" as const, id: remixPages[0].id } } : {}),
    main: { kind: "view", view: remixPageViews[index]!.ref, cardinality: "one", presentation: "page" },
    slots: [],
  }),
);
export default defineExtension({
  commands: [advanceIssue],
  views: remixViews,
  pages,
  navigationItems: [
    defineNavigationItem({
      id: "remix",
      label: l10n("navigation.remix", "Remix"),
      icon: "blend",
      owner: workbenchModes.project,
      group: "Examples",
      slot: "content",
      action: { kind: "page", page: { kind: "page", id: "remix" } },
    }),
  ],
});
