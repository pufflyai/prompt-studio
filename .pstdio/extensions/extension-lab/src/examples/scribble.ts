import {
  defineExtension,
  defineNavigationItem,
  definePage,
  definePlacement,
  l10n,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { defineExampleEnvironment } from "../definition";
import { resolveScribblePage, resolveScribblePages, scribbleCommands } from "../scribble-commands";
import { scribbleDocumentView } from "../scribble-document-view";
import { scribbleLinksView } from "../scribble-links-view";
import { scribbleDocumentPage, scribbleDocumentPath, scribbleStartPage } from "../scribble-refs";
import { scribbleStartView } from "../scribble-start-view";
import { scribbleTree } from "../scribble-tree";
import { exampleResources } from "../state-defaults";

const environment = defineExampleEnvironment({
  name: "scribble",
  label: "Scribble",
  icon: "NotebookPen",
  resourceIcon: "FileText",
  regions: ["main", "side"],
  chrome: { sidenav: scribbleTree.ref, activity: false, status: false },
  regionSettings: {
    sidenav: { size: { defaultPx: 205, minPx: 145, maxPx: 320 }, canClose: false },
  },
});
/** A linked note opens beside the one that mentions it. */
const linkedNote = definePlacement({
  id: "scribble-linked-note",
  mode: environment.mode.ref,
  region: "side",
  addableIn: ["side"],
  item: {
    kind: "binding",
    binding: { kinds: [environment.resourceKind.ref], view: scribbleDocumentView.ref, cardinality: "many" },
  },
});
const startPage = definePage({
  id: scribbleStartPage.id,
  title: l10n("pages.scribble", "Scribble"),
  icon: "notebook-pen",
  path: "scribble",
  mode: environment.mode.ref,
  main: { kind: "view", view: scribbleStartView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const page = definePage({
  id: scribbleDocumentPage.id,
  title: l10n("pages.scribbleDocument", "Page"),
  path: scribbleDocumentPath,
  mode: environment.mode.ref,
  parent: startPage.ref,
  resource: { kinds: [environment.resourceKind.ref] },
  main: { kind: "view", view: scribbleDocumentView.ref, cardinality: "one", presentation: "page" },
  slots: [],
});
const navigation = defineNavigationItem({
  id: "scribble",
  label: l10n("navigation.scribble", "Scribble"),
  icon: "NotebookPen",
  owner: workbenchModes.project,
  group: "Examples",
  slot: "content",
  action: { kind: "page", page: page.ref, resource: exampleResources.scribble[0] },
});
export const example = { ...environment, page, navigation };
export default defineExtension({
  commands: scribbleCommands,
  modes: [environment.mode],
  themes: [environment.theme],
  resourceKinds: [
    {
      ...environment.resourceKind,
      resolve: resolveScribblePage.ref,
      resolveMany: resolveScribblePages.ref,
      activity: { comments: true, changes: true },
    },
  ],
  pages: [startPage, page],
  views: [scribbleStartView, scribbleDocumentView, scribbleLinksView, scribbleTree],
  placements: [linkedNote],
  navigationItems: [navigation],
});
