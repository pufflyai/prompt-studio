import {
  defineExtension,
  defineNavigationItem,
  definePage,
  definePlacement,
  defineResourceKind,
  defineView,
  workbenchModes,
} from "@pstdio/sdk/extensions";
import { Include, Panel, Tab, Table, Tabs, Tree } from "@pstdio/sdk/extensions/components";

const mode = workbenchModes.project;
const parcel = defineResourceKind({ id: "parcel", label: "Parcel" });
const nodes = (id: string, label: string) => () => [
  { id: "today", label: "Today", collapsible: false, nodes: [{ id, label }] },
];
const depot = defineView({
  id: "depot",
  title: "Depot",
  body: { kind: "composed", render: () => <Tree body={nodes("gate", "Gate open")} /> },
});
const history = defineView({
  id: "history",
  title: "History",
  body: {
    kind: "composed",
    render: () => (
      <Table
        columns={[{ id: "title", label: "Title" }]}
        query={() => ({ rows: [{ id: "packed", values: { title: "Packed in Zurich" } }] })}
      />
    ),
  },
});
const labels = defineView({
  id: "labels",
  title: "Labels",
  body: {
    kind: "composed",
    render: () => (
      <Table
        columns={[{ id: "title", label: "Title" }]}
        query={() => ({ rows: [{ id: "fragile", values: { title: "Fragile label" } }] })}
      />
    ),
  },
});
const detail = defineView({
  id: "detail",
  title: "Parcel",
  body: {
    kind: "composed",
    render: () => (
      <>
        <Tabs>
          <Tab id="details" title="Details">
            <Tree body={nodes("weight", "Two kilograms")} />
          </Tab>
          <Tab id="history" title="History">
            <Include view={history} />
          </Tab>
        </Tabs>
        <Panel id="history" title="Labels" side="right">
          <Include view={labels} />
        </Panel>
      </>
    ),
  },
});
const depotPage = definePage({ id: "depot", title: "Depot", path: "depot", mode, view: depot.ref });
const parcelPage = definePage({
  id: "parcel",
  title: "Parcel",
  path: "parcel",
  mode,
  parent: depotPage.ref,
  resource: { kinds: [parcel.ref] },
  view: detail.ref,
});
/** Shows every parcel in one view that stays open. */
const track = defineView({
  id: "track",
  title: "Track parcel",
  body: { kind: "composed", render: () => <Include view={detail} /> },
});
const trackPage = definePage({
  id: "track",
  title: "Track parcel",
  path: "track",
  mode,
  parent: depotPage.ref,
  resource: { kinds: [parcel.ref] },
  view: track.ref,
  reuseViewForResources: true,
});
const side = definePlacement({
  id: "side",
  mode,
  region: "side",
  item: { kind: "binding", binding: { kinds: [parcel.ref], view: detail.ref } },
});
const blue = { type: parcel.id, id: "blue", label: "Blue parcel" };
const red = { type: parcel.id, id: "red", label: "Red parcel" };
const link = (id: string, label: string, action: Parameters<typeof defineNavigationItem>[0]["action"]) =>
  defineNavigationItem({ id, label, icon: "package", owner: mode, action });

export default defineExtension({
  resourceKinds: [parcel],
  views: [depot, detail, track, history, labels],
  pages: [depotPage, trackPage, parcelPage],
  placements: [side],
  navigationItems: [
    link("depot", "Depot", { kind: "page", page: depotPage.ref }),
    link("side", "Blue beside", { kind: "panel", panel: side.ref, resource: blue }),
    link("blue", "Blue page", { kind: "page", page: parcelPage.ref, resource: blue }),
    link("red", "Red history", { kind: "page", page: parcelPage.ref, resource: red, tab: "history" }),
    link("track-blue", "Track blue", { kind: "page", page: trackPage.ref, resource: blue, tab: "history" }),
    link("track-red", "Track red", { kind: "page", page: trackPage.ref, resource: red }),
  ],
});
