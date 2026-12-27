import {
  defineExtension,
  defineKeybinding,
  defineNavigationItem,
  l10n,
  packageAsset,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { authoringDraftFailed } from "./src/authoring-draft-hook";
import { renderBook } from "./src/book-presentation";
import { commands } from "./src/commands";
import { header, openCommand, page, panelView, revisitPage, tabs, view } from "./src/navigation";
import { bookKinds } from "./src/records";
import { decisionViewer, resourceContributions } from "./src/resources";

export default defineExtension({
  storage: { kinds: bookKinds },
  settings: {
    properties: {
      workspaceId: {
        type: "string",
        scope: "project",
        default: "",
        title: l10n("book.settings.workspace", "Book workspace"),
      },
      targetBranch: {
        type: "string",
        scope: "project",
        default: "main",
        title: l10n("book.settings.target-branch", "Accepted target branch"),
      },
    },
  },
  defaultLocale: "en",
  hooks: [authoringDraftFailed],
  translations: { fr: packageAsset("./l10n/fr.json", import.meta.url) },
  commands: [...Object.values(commands), openCommand, ...resourceContributions.map((item) => item.resolve)],
  resourceKinds: resourceContributions.map((item) => item.kind),
  // Each versioned rule has a decision entry. Keep rule links resolvable without duplicate search results.
  commandPaletteResources: resourceContributions
    .filter((item) => item.kind.id !== "requirement")
    .map((item) => item.search),
  views: [view, renderBook(panelView), header, ...tabs],
  placements: [decisionViewer],
  pages: [page, revisitPage, ...resourceContributions.map((item) => item.page)],
  navigationItems: [
    defineNavigationItem({
      id: "book",
      label: l10n("book.title", "Decision Book"),
      icon: "book-open",
      owner: workbenchModes.project,
      action: { kind: "page", page: page.ref },
    }),
  ],
  keybindings: [
    defineKeybinding({ id: "go-book", layer: "go", key: "R", sticky: true, action: { kind: "page", page: page.ref } }),
  ],
});
