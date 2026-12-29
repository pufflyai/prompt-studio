import { defineMode, defineNavigationItem, definePage, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { marmaladeActionBar } from "../apps/marmalade/marmalade-action-bar";
import {
  deleteMarmaladeDocument,
  renameMarmaladeDocument,
  resolveMarmaladeDocument,
  restoreMarmaladeSample,
} from "../apps/marmalade/marmalade-document-commands";
import { marmaladeDocumentsView } from "../apps/marmalade/marmalade-documents-view";
import { marmaladeEditor } from "../apps/marmalade/marmalade-editor-view";
import { marmaladeLayersView } from "../apps/marmalade/marmalade-layers-view";
import { marmaladeProperties } from "../apps/marmalade/marmalade-properties-view";
import { marmaladeDocumentPage, marmaladeDocumentsPage } from "../apps/marmalade/marmalade-refs";
import { marmaladeShortcuts } from "../apps/marmalade/marmalade-shortcuts";
import { defineExampleEnvironment, webview } from "../definition";
import { exampleResources } from "../state-defaults";

const status = webview("marmalade-status", "Document status");
const { theme, mode, resourceKind } = defineExampleEnvironment({
  name: "marmalade",
  label: "Marmalade",
  icon: "Image",
  regions: ["main"],
  floatingPanels: "hidden",
  chrome: { sidenav: false, activity: marmaladeActionBar.ref, status: status.ref },
});
// The tools and the document's status belong to an open document, so the list of documents leaves them out.
const documentsMode = defineMode({
  id: "marmalade-documents",
  label: l10n("modes.marmaladeDocuments", "Marmalade documents"),
  icon: "Image",
  regions: ["main"],
  defaultTheme: theme.ref,
  floatingPanels: "hidden",
  chrome: { sidenav: false, activity: false, status: false },
  singleHeader: true,
  regionSettings: { main: { alwaysShowTabs: false } },
});
const homePage = definePage({
  id: marmaladeDocumentsPage.id,
  title: l10n("pages.marmalade", "Marmalade"),
  icon: "Image",
  path: "marmalade",
  mode: documentsMode.ref,
  view: marmaladeDocumentsView.ref,
});
const page = definePage({
  id: marmaladeDocumentPage.id,
  title: l10n("pages.marmaladeDocument", "Document"),
  icon: "Image",
  path: "marmalade/resource",
  mode: mode.ref,
  parent: homePage.ref,
  resource: { kinds: [resourceKind.ref] },
  view: marmaladeEditor.ref,
});
const navigation = defineNavigationItem({
  id: "marmalade",
  label: l10n("navigation.marmalade", "Marmalade"),
  icon: "Image",
  owner: workbenchModes.project,
  group: "Examples",
  slot: "content",
  action: { kind: "page", page: page.ref, resource: exampleResources.marmalade[0] },
});
export default {
  modes: [mode, documentsMode],
  themes: [theme],
  resourceKinds: [
    {
      ...resourceKind,
      resolve: resolveMarmaladeDocument.ref,
      // Every row and tab of a document offers these, which keeps the bar above the canvas short.
      actions: [
        { command: renameMarmaladeDocument.ref, icon: "pencil" },
        { command: restoreMarmaladeSample.ref, icon: "rotate-ccw", when: { metadata: { sample: true } } },
        { command: deleteMarmaladeDocument.ref, icon: "trash-2", when: { metadata: { sample: false } } },
      ],
    },
  ],
  pages: [homePage, page],
  views: [
    marmaladeEditor,
    marmaladeLayersView,
    marmaladeProperties,
    marmaladeDocumentsView,
    marmaladeActionBar,
    status,
  ],
  keybindings: marmaladeShortcuts(marmaladeEditor.ref),
  navigationItems: [navigation],
};
