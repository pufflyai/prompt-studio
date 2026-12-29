import {
  type PageContribution,
  type PageRef,
  type ResourceKindRef,
  type ViewRef,
  workbenchModes,
} from "@pstdio/sdk/extensions";

// This fixture keeps the page format of extensions that were built before `<Tabs>`. Their Main slots become sections of one view.
export const definePage = (page: Omit<PageContribution, "ref" | "panels">) => ({
  ...page,
  ref: { kind: "page" as const, id: page.id },
  panels: {},
});

export const createDocumentLayoutPages = (
  parent: PageRef,
  kind: ResourceKindRef,
  empty: ViewRef,
  optional: ViewRef,
) => [
  definePage({
    id: "document-layout",
    title: "Document layout",
    path: "document-layout",
    parent,
    mode: workbenchModes.project,
    resource: { kinds: [kind] },
    document: { metadataKey: "document" },
    main: { kind: "panels", empty },
    slots: [
      { id: "marker", region: "main", item: { kind: "view", view: empty, presence: "fixed" } },
      { id: "optional", region: "main", item: { kind: "view", view: optional, presence: "open" } },
    ],
  }),
  definePage({
    id: "document-preview",
    title: "Document preview",
    path: "document-preview",
    parent,
    mode: workbenchModes.project,
    resource: { kinds: [kind] },
    document: { metadataKey: "document" },
    main: { kind: "view", view: optional, cardinality: "one", presentation: "page" },
    slots: [],
  }),
];
